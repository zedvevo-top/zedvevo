import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import { broadcastLiveDataSync, clearStaleLocalDataCaches, purgeStaleBrowserCaches } from '../utils/refreshHelper';
import { triggerPushEventApi } from '../services/pushService';
import { recordAdminLogToServer } from '../services/auditLogService';
import { triggerAdsterraPopunderOnVideoSection } from '../utils/adsterraPopunder';
import {
  User,
  auth,
  onAuthStateChanged,
  onPasswordRecovery,
  completePasswordRecovery,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithPopup,
  updateProfile,
  reauthenticateWithCredential,
  EmailAuthProvider,
  linkWithCredential,
  updatePassword,
  verifyBeforeUpdateEmail,
  signOut,
  handleFirestoreError,
  reportFirestoreListenerError,
  setFirebaseAdminDiagnosticMode,
  consumeOAuthErrorFromUrl,
  hadOAuthCallbackAtBoot,
  consumePendingOAuthRedirect,
  onAuthError,
  OperationType,
} from '../lib/supabaseAuthCompat';
import {
  db,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  increment,
  writeBatch,
} from '../lib/disabledFirestoreCompat';
import {
  AccountRole,
  UserRole,
  ArtistProfile,
  PublicProfile,
  UserPrivate,
  MusicTrack,
  AlbumItem,
  PlaylistItem,
  PodcastShow,
  PodcastEpisode,
  WeeklyTopSongEntry,
  YouTubeUploadJob,
  YouTubeUploadHistoryEntry,
  OfficialYouTubeStatus,
  UnifiedLike,
  LikeTargetType,
  AdvertisementItem,
  AdProvider,
  AdvertisementAnalyticEvent,
  AdvertisementPlacement,
  AdvertisementFormat,
  AdsterraConfig,
  DeviceTargeting,
  JingleItem,
  JingleSettings,
  AudioProcessingJob,
  DownloadRecord,
  StreamingHistoryEntry,
  WatchHistoryEntry,
  VideoBookmark,
  AdminLog,
  ActivityActionType,
  ActivityLog,
  HomepageSectionConfig,
  VideoItem,
  FeedPost,
  FeedComment,
  VideoComment,
  SavedPost,
  ContentReport,
  AdCampaign,
  HeroBanner,
  PaymentRecord,
  WithdrawalRequest,
  MobileMoneyNetwork,
  UploadRecord,
  UploadPayment,
  UploadProcessingJob,
  NotificationItem,
  AdminSettings,
  AdminRecord,
  SiteMetrics,
  YouTubeChannelVideo,
  SocialConnection,
  IntegrationStatus,
  AwardsCampaign,
  AwardCategory,
  AwardNominee,
  AwardRegistration,
  AwardVote,
  AwardTransaction,
  AwardSettings,
  UserVideoPreferences,
  ThumbnailVariants,
  DownloadCenterTarget,
  DownloadFormatOption,
  FacebookShareTarget,
  FacebookFeedPost,
  FacebookPostEngagement,
  MetaPublicConfig,
} from '../types';
import {
  computeFileSha256,
  fetchOfficialYouTubeStatus,
  authorizeOfficialYouTubeChannel,
  disconnectOfficialYouTube,
  fetchOfficialZedvevoVideos,
  fetchAdminYouTubeConfig,
  DEFAULT_YOUTUBE_OAUTH_CLIENT_ID,
  uploadVideoToOfficialZedvevo,
  retryOfficialYouTubeUpload,
  CentralUploadError,
  processTrackJingle,
  processMediaThumbnailApi,
  fetchJinglesConfigApi,
  saveJinglesConfigApi,
  deleteJingleApi,
  getBrandedDownloadUrl,
  getAuthorizedVideoDownloadUrl,
  uploadDeviceFile,
  rehydrateMissingAudioFromVault,
  autoRehydrateMediaFromVault,
  registerShareMetadata,
  resolveShareMetadata,
  ShareContentType,
  JingleProcessingResult,
  fetchAdminAwardsLedger,
  initiatePublicAwardVoteApi,
} from '../services/uploadService';
import { getAudioFromVault } from '../utils/audioVault';
import {
  buildSongMetadataFields,
  buildVideoMetadataFields,
  deriveVariantsFromManagedUrl,
  resolveTrackArtwork,
  resolveVideoArtwork,
  toSupabaseCdnUrl,
} from '../utils/mediaMetadata';
import { fetchMetaPublicConfig, logDownloadEvent, triggerMetaAutoPublish } from '../services/downloadMetaService';
import { triggerAdsterraPopunderOnDownload } from '../utils/adsterraPopunder';
import {
  fetchAllSupabaseCatalog,
  getSupabaseAccessToken,
  getSupabaseClient,
  hasStoredSupabaseSession,
  subscribeSupabaseRealtime,
  type SupabaseRealtimeStatus,
  type SupabaseTableName,
} from '../lib/supabase';
import {
  autoFollowAdminsInSupabase,
  getSupabaseSyncAuthHeaders,
  migrateLocalMediaToSupabase,
  mirrorDeleteToSupabase,
  pushCollectionsToSupabase,
  syncOwnItemToSupabase,
  toggleFollowInSupabase,
} from '../services/supabaseSyncService';

const FIRESTORE_CATALOG_DISCONNECTED = true;

const FIRESTORE_TO_SUPABASE_TABLE: Record<
  'musicTracks' | 'videos' | 'feedPosts' | 'albums' | 'playlists',
  SupabaseTableName
> = {
  musicTracks: 'music_tracks',
  videos: 'videos',
  feedPosts: 'feed_posts',
  albums: 'albums',
  playlists: 'playlists',
};

function normalizeValueForSupabaseHash(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(normalizeValueForSupabaseHash);
  const rec = value as Record<string, unknown>;
  if (typeof rec.toMillis === 'function') {
    try {
      return (rec.toMillis as () => number)();
    } catch {
      return null;
    }
  }
  if (typeof rec.seconds === 'number' && typeof rec.nanoseconds === 'number') {
    return rec.seconds * 1000 + Math.floor(rec.nanoseconds / 1e6);
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(rec).sort()) {
    if (key === 'createdAt' || key === 'updatedAt' || key === 'created_at' || key === 'updated_at') {
      continue;
    }
    const v = rec[key];
    if (v !== undefined) out[key] = normalizeValueForSupabaseHash(v);
  }
  return out;
}

function hashSupabaseRows(rows: Record<string, unknown>[] | undefined): string {
  if (!rows || rows.length === 0) return '0:0';
  const sorted = rows
    .map((r) => ({ id: String(r.id || r.uid || ''), data: normalizeValueForSupabaseHash(r) }))
    .filter((entry) => entry.id.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  const serialized = JSON.stringify(sorted);
  let hash = 2166136261;
  for (let i = 0; i < serialized.length; i++) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${sorted.length}:${(hash >>> 0).toString(36)}`;
}

function isPermissionDeniedFirestoreError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes('permission-denied') || msg.includes('insufficient permissions');
}

function cleanObject<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined && val !== '') {
      result[key] = val;
    }
  }
  return result;
}

function cleanObjectDeep<T extends Record<string, unknown>>(
  obj: T,
  preserveEmptyKeys: Set<string> = new Set()
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    if (val === '' && !preserveEmptyKeys.has(key)) continue;
    if (Array.isArray(val)) {
      result[key] = val
        .filter((item) => item !== undefined)
        .map((item) =>
          item && typeof item === 'object' && Object.getPrototypeOf(item) === Object.prototype
            ? cleanObjectDeep(item as Record<string, unknown>, preserveEmptyKeys)
            : item
        );
      continue;
    }
    if (val && typeof val === 'object' && Object.getPrototypeOf(val) === Object.prototype) {
      result[key] = cleanObjectDeep(val as Record<string, unknown>, preserveEmptyKeys);
      continue;
    }
    result[key] = val;
  }
  return result;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

const ADSTERRA_CONFIG_DOC_ID = 'zed_adsterra_integration_config';
const ADSTERRA_CONFIG_MARKER = '__zed_adsterra_config__';
const AD_META_FMT_PREFIX = '__fmt:';
const AD_META_PUB_PREFIX = '__pub:';
const AD_META_ZONE_PREFIX = '__zone:';
const LEGACY_UNSUPPORTED_AD_FORMATS = new Set<AdvertisementFormat>([
  'native_banner',
  'social_bar',
  'popunder',
  'direct_link',
]);

interface FallbackAdsterraState {
  updatedAtMs: number;
  adsterraConfig?: AdsterraConfig;
  extraSettings?: Partial<AdminSettings>;
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const msg = typeof err === 'string' ? err.toLowerCase() : '';
    return msg.includes('permission-denied') || msg.includes('missing or insufficient permissions');
  }
  const code = (err as { code?: unknown }).code;
  if (code === 'permission-denied') return true;
  const message = String((err as { message?: unknown }).message || '').toLowerCase();
  return message.includes('permission-denied') || message.includes('missing or insufficient permissions');
}

function omitObjectKeys<T extends Record<string, unknown>>(obj: T, keys: readonly string[]): Record<string, unknown> {
  const drop = new Set(keys);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!drop.has(k)) out[k] = v;
  }
  return out;
}

function isAdsterraConfigDoc(ad: Partial<AdvertisementItem> | null | undefined, docId?: string): boolean {
  const id = docId || ad?.id;
  if (id === ADSTERRA_CONFIG_DOC_ID) return true;
  return Array.isArray(ad?.targetSections) && ad.targetSections.includes(ADSTERRA_CONFIG_MARKER);
}

function parseFallbackAdsterraPayload(rawAdCode?: string): FallbackAdsterraState | null {
  const raw = (rawAdCode || '').trim();
  if (!raw || !raw.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(raw) as {
      v?: number;
      updatedAtMs?: number;
      adsterraConfig?: AdsterraConfig;
      extraSettings?: Partial<AdminSettings>;
    };
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.adsterraConfig && !parsed.extraSettings) return null;
    const updatedAtMs = Number(parsed.updatedAtMs ?? parsed.adsterraConfig?.updatedAtMs ?? 0) || 1;
    const normalizedConfig = parsed.adsterraConfig
      ? {
          ...parsed.adsterraConfig,
          updatedAtMs: parsed.adsterraConfig.updatedAtMs ?? updatedAtMs,
        }
      : undefined;
    return {
      updatedAtMs,
      adsterraConfig: normalizedConfig,
      extraSettings: parsed.extraSettings,
    };
  } catch {
    return null;
  }
}

function mergeAdsterraConfigs(
  primary?: AdsterraConfig,
  fallback?: AdsterraConfig
): AdsterraConfig | undefined {
  if (!primary && !fallback) return undefined;
  if (!primary) return fallback;
  if (!fallback) return primary;
  const primaryTs = Number(primary.updatedAtMs ?? 0);
  const fallbackTs = Number(fallback.updatedAtMs ?? 0);
  return fallbackTs >= primaryTs ? fallback : primary;
}

function applyFallbackAdSettings(
  base: AdminSettings,
  fallback: FallbackAdsterraState | null
): AdminSettings {
  if (!fallback) return base;
  const mergedAdsterra = mergeAdsterraConfigs(base.adsterraConfig, fallback.adsterraConfig);
  const next: AdminSettings = {
    ...base,
    ...(fallback.extraSettings || {}),
    ...(mergedAdsterra ? { adsterraConfig: mergedAdsterra } : {}),
  };
  if (mergedAdsterra?.publisherId && !next.adsterraPublisherId) {
    next.adsterraPublisherId = mergedAdsterra.publisherId;
  }
  if (mergedAdsterra?.popunderUrl && !next.adsterraPopunderUrl) {
    next.adsterraPopunderUrl = mergedAdsterra.popunderUrl;
  }
  return next;
}

function decodeLegacyAdvertisement(ad: AdvertisementItem): AdvertisementItem {
  const sections = Array.isArray(ad.targetSections) ? ad.targetSections : [];
  let decodedFmt = ad.adFormat;
  let decodedPub = ad.publisherId;
  let decodedZone = ad.zoneId;
  const cleanSections: string[] = [];

  for (const entry of sections) {
    if (typeof entry !== 'string') continue;
    if (entry.startsWith(AD_META_FMT_PREFIX)) {
      const val = entry.slice(AD_META_FMT_PREFIX.length).trim() as AdvertisementFormat;
      if (val) decodedFmt = val;
    } else if (entry.startsWith(AD_META_PUB_PREFIX)) {
      if (!decodedPub) decodedPub = entry.slice(AD_META_PUB_PREFIX.length).trim();
    } else if (entry.startsWith(AD_META_ZONE_PREFIX)) {
      if (!decodedZone) decodedZone = entry.slice(AD_META_ZONE_PREFIX.length).trim();
    } else if (entry !== ADSTERRA_CONFIG_MARKER) {
      cleanSections.push(entry);
    }
  }

  return {
    ...ad,
    adFormat: decodedFmt,
    publisherId: decodedPub,
    zoneId: decodedZone,
    targetSections: cleanSections,
  };
}

function buildLegacyAdMetadataSections(
  baseSections: string[] | undefined,
  realFormat?: AdvertisementFormat,
  publisherId?: string,
  zoneId?: string
): string[] {
  const cleaned = (baseSections || []).filter(
    (s) =>
      typeof s === 'string' &&
      !s.startsWith(AD_META_FMT_PREFIX) &&
      !s.startsWith(AD_META_PUB_PREFIX) &&
      !s.startsWith(AD_META_ZONE_PREFIX) &&
      s !== ADSTERRA_CONFIG_MARKER
  );
  const meta: string[] = [];
  if (realFormat && LEGACY_UNSUPPORTED_AD_FORMATS.has(realFormat)) {
    meta.push(`${AD_META_FMT_PREFIX}${realFormat}`);
  }
  if (publisherId?.trim()) {
    meta.push(`${AD_META_PUB_PREFIX}${publisherId.trim().slice(0, 64)}`);
  }
  if (zoneId?.trim()) {
    meta.push(`${AD_META_ZONE_PREFIX}${zoneId.trim().slice(0, 128)}`);
  }
  return [...cleaned, ...meta].slice(0, 20);
}

function buildLegacyAdsterraCodeIfEmpty(
  adCode: string | undefined,
  zoneId: string | undefined,
  adFormat: AdvertisementFormat | undefined
): string | undefined {
  if (adCode && adCode.trim()) return adCode;
  const trimmedZone = (zoneId || '').trim();
  if (!trimmedZone || adFormat === 'direct_link') return adCode;
  if (/^https?:\/\//i.test(trimmedZone)) {
    return `<script async="async" data-cfasync="false" src="${trimmedZone}"></script>`;
  }
  const safeZone = trimmedZone.replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safeZone) return adCode;
  return `<script type="text/javascript">\n  atOptions = {\n    'key' : '${safeZone}',\n    'format' : 'iframe',\n    'height' : 90,\n    'width' : 728,\n    'params' : {}\n  };\n</script>\n<script type="text/javascript" src="https://www.highperformanceformat.com/${safeZone}/invoke.js"></script>`;
}

export const SUPER_ADMIN_EMAILS = new Set([
  'songiezkuchalo@gmail.com',
  'topkuchalo@gmail.com',
  'aluyetaxizambia@gmail.com',
  'bantuplayservice@gmail.com',
  'zedvevopro@gmail.com',
]);

export function makeContentSlug(title: string, id: string): string {
  const base = (title || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  const suffix = id.replace(/[^a-zA-Z0-9]/g, '').slice(-6) || Date.now().toString(36);
  return `${base || 'zedvevo'}-${suffix}`;
}

export function getPublicShareBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = (window.location.hostname || '').toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.run.app') ||
      host.endsWith('.vercel.app') ||
      host === 'zedvevo.xyz' ||
      host.endsWith('.zedvevo.xyz')
    ) {
      return window.location.origin.replace(/\/+$/, '');
    }
  }
  return 'https://zedvevo.xyz';
}

export function buildPublicShareUrl(type: ShareContentType, slugOrId = ''): string {
  const base = getPublicShareBaseUrl();
  const cleanKey = (slugOrId || '').trim();
  if (type === 'home') return `${base}/`;
  if (type === 'awards') {
    return cleanKey && cleanKey !== 'awards' ? `${base}/awards/${encodeURIComponent(cleanKey)}` : `${base}/awards`;
  }
  return `${base}/${type}/${encodeURIComponent(cleanKey)}`;
}

export function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') return Date.parse(ts) || 0;
  if (typeof ts === 'object' && ts !== null) {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function getCurrentWeekWindow(): { periodId: string; weekStart: string; weekEnd: string; weekStartMs: number } {
  const now = new Date();
  const day = now.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday));
  const sunday = new Date(monday.getTime() + 6 * 24 * 60 * 60 * 1000);
  const weekStart = monday.toISOString().split('T')[0];
  const weekEnd = sunday.toISOString().split('T')[0];
  return {
    periodId: weekStart,
    weekStart,
    weekEnd,
    weekStartMs: monday.getTime(),
  };
}

export const DEFAULT_HOMEPAGE_SECTIONS: HomepageSectionConfig[] = [
  { id: 'featured_artists', title: 'Featured Artists', enabled: true },
  { id: 'top5_weekly', title: 'Top 5 Songs of the Week', enabled: true },
  { id: 'trending_music', title: 'Trending Music', enabled: true },
  { id: 'latest_releases', title: 'Latest Releases', enabled: true },
  { id: 'podcasts', title: 'Podcast by Zedvevo', enabled: true },
  { id: 'trending_videos', title: 'Trending Videos', enabled: true },
  { id: 'popular_albums', title: 'Popular Albums', enabled: true },
  { id: 'new_music', title: 'New Music', enabled: true },
  { id: 'recommended_playlists', title: 'Recommended Playlists', enabled: true },
  { id: 'recently_played', title: 'Recently Played', enabled: true },
  { id: 'featured_creators', title: 'Featured Creators', enabled: true },
  { id: 'zedvevo_exclusive', title: 'Zedvevo Exclusive', enabled: true },
];

export function getEffectiveUploadFee(
  settings: Partial<AdminSettings> | undefined,
  uploadType: 'song' | 'video'
): number {
  if (settings?.requireUploadFee === false) return 0;
  const rawSong = Number(settings?.songPublishFeeZmw);
  const songFee = Number.isFinite(rawSong) && rawSong >= 0 ? Math.round(rawSong * 100) / 100 : 12;
  if (uploadType === 'song') return songFee;
  const rawVideo = Number(settings?.videoPublishFeeZmw);
  return Number.isFinite(rawVideo) && rawVideo >= 0 ? Math.round(rawVideo * 100) / 100 : songFee;
}

const DEFAULT_SETTINGS: AdminSettings = {
  songPublishFeeZmw: 12,
  videoPublishFeeZmw: 12,
  albumPublishFeeZmw: 75,
  distributionFeeZmw: 150,
  annualPlanFeeZmw: 250,
  platformCommissionPct: 20,
  adsterraPopunderUrl: '',
  appName: 'Zedvevo',
  appDescription: 'Music · Videos · Podcasts · Creators',
  logoUrl: '',
  faviconUrl: '',
  heroBannerUrl: '',
  backgroundImageUrl: '',
  primaryColor: '#071B3A',
  secondaryColor: '#102D52',
  accentColor: '#236BCE',
  announcementText: '',
  homepageSections: DEFAULT_HOMEPAGE_SECTIONS,
  navLabels: {
    home: 'Home',
    music: 'Music',
    videos: 'Videos',
    podcasts: 'Podcasts',
    artists: 'Artists',
    awards: 'Local Awards',
    upload: 'Upload',
    library: 'Library',
    profile: 'Profile',
  },
  maintenanceMode: false,
  maintenanceMessage: '',
  allowRegistrations: true,
  allowSongUploads: true,
  allowVideoUploads: true,
  allowFeedPosts: true,
  allowComments: true,
  requireUploadFee: true,
  defaultDownloadsEnabled: true,
  enableYouTubeDiscovery: true,
  showSiteViewsCounter: true,
  showHeroBanner: true,
  showMostViewedHome: true,
  seoMetaTitle: '',
  seoMetaDescription: '',
  seoKeywords: '',
  socialLinks: {
    helpEnabled: true,
    helpLabel: 'Help',
    helpMessage: 'Hello Zedvevo Support, I need assistance with the Zedvevo platform.',
  },
  googleAdSenseClientId: '',
  adsterraPublisherId: '',
  adsterraConfig: {
    enabled: false,
    publisherId: '',
    socialBarEnabled: false,
    socialBarZoneId: '',
    socialBarCode: '',
    popunderEnabled: false,
    popunderZoneId: '',
    popunderCode: '',
    popunderUrl: '',
    placements: {
      homepage_hero: { enabled: false, zoneId: '', format: 'banner', adCode: '' },
      music: { enabled: false, zoneId: '', format: 'banner', adCode: '' },
      videos: { enabled: false, zoneId: '', format: 'banner', adCode: '' },
      podcasts: { enabled: false, zoneId: '', format: 'banner', adCode: '' },
      between_listings: { enabled: false, zoneId: '', format: 'native_banner', adCode: '' },
    },
  },
  playerBrandName: 'Zedvevo',
  playerLogoUrl: '',
  playerPrimaryColor: '#071B3A',
  playerAccentColor: '#236BCE',
  playerAutoplayDefault: true,
  playerDefaultDownloadsEnabled: true,
  playerShowDownloadMenu: true,
  playerShowHomeSection: true,
  playerRecommendationCategories: ['Up Next', 'Related', 'Top Zambian', 'Trending', 'More Videos'],
};

const DEFAULT_USER_VIDEO_PREFS: UserVideoPreferences = {
  autoplay: true,
  playbackRate: 1,
  preferredQuality: 'auto',
  captionsEnabled: false,
  muted: false,
  volume: 0.85,
  notificationsChannelIds: [],
};

const CATALOG_CACHE_KEY = 'zedvevo_catalog_cache_v1';
const VIDEO_PREFS_STORAGE_KEY = 'zedvevo_video_prefs_v1';
const RECENT_YT_RECS_KEY = 'zedvevo_recent_yt_recs_v1';
const GUEST_WATCH_HISTORY_KEY = 'zedvevo_guest_watch_history_v1';

interface CachedCatalogSnapshot {
  ts?: number;
  adminSettings?: Partial<AdminSettings>;
  profiles?: PublicProfile[];
  artistProfiles?: ArtistProfile[];
  tracks?: MusicTrack[];
  albums?: AlbumItem[];
  playlists?: PlaylistItem[];
  videos?: VideoItem[];
  feedPosts?: FeedPost[];
  podcasts?: PodcastShow[];
  podcastEpisodes?: PodcastEpisode[];
  heroBanners?: HeroBanner[];
  advertisements?: AdvertisementItem[];
  officialZedvevoVideos?: YouTubeChannelVideo[];
  youtubeDiscoverVideos?: YouTubeChannelVideo[];
  awardsCampaigns?: AwardsCampaign[];
  awardCategories?: AwardCategory[];
  awardNominees?: AwardNominee[];
}

interface BootCatalogPayload {
  ok?: boolean;
  authoritative?: boolean;
  ts?: number;
  tablesOk?: Record<string, boolean>;
  artistProfiles?: ArtistProfile[];
  profiles?: PublicProfile[];
  tracks?: MusicTrack[];
  albums?: AlbumItem[];
  playlists?: PlaylistItem[];
  videos?: VideoItem[];
  podcasts?: PodcastShow[];
  podcastEpisodes?: PodcastEpisode[];
  awardsCampaigns?: AwardsCampaign[];
  awardCategories?: AwardCategory[];
  awardNominees?: AwardNominee[];
  heroBanners?: HeroBanner[];
  advertisements?: AdvertisementItem[];
  ads?: AdCampaign[];
  feedPosts?: FeedPost[];
  weeklyTopSongs?: WeeklyTopSongEntry[];
  appSettings?: Array<Record<string, unknown>>;
}

function readBootCatalog(): BootCatalogPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = (window as unknown as { __ZEDVEVO_BOOT_CATALOG__?: unknown }).__ZEDVEVO_BOOT_CATALOG__;
    if (!raw || typeof raw !== 'object') return null;
    const payload = raw as BootCatalogPayload;
    return payload.ok === false ? null : payload;
  } catch {
    return null;
  }
}

function readCatalogCache(): CachedCatalogSnapshot {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CachedCatalogSnapshot;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const AUTH_PROFILE_CACHE_KEY = 'zedvevo_auth_profile_cache_v1';

interface CachedAuthSession {
  uid: string;
  profile: PublicProfile | null;
  isAdmin: boolean;
}

function readAuthProfileCache(expectedUid?: string): CachedAuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAuthSession;
    if (!parsed || typeof parsed !== 'object' || !parsed.uid) return null;
    if (expectedUid && parsed.uid !== expectedUid) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeAuthProfileCache(uid: string, profile: PublicProfile | null, isAdmin: boolean): void {
  try {
    localStorage.setItem(AUTH_PROFILE_CACHE_KEY, JSON.stringify({ uid, profile, isAdmin }));
  } catch {
    // Ignore storage error
  }
}

function clearAuthProfileCache(): void {
  try {
    localStorage.removeItem(AUTH_PROFILE_CACHE_KEY);
  } catch {
    // Ignore storage error
  }
}

function getFollowedIdsCacheKey(uid: string): string {
  return `zedvevo_following_v1_${uid}`;
}

function readFollowedIdsLocal(uid: string): Set<string> {
  try {
    const raw = localStorage.getItem(getFollowedIdsCacheKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0));
  } catch {
    return new Set();
  }
}

function writeFollowedIdsLocal(uid: string, ids: Set<string>): void {
  try {
    localStorage.setItem(getFollowedIdsCacheKey(uid), JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage error
  }
}

function getLocalLikesKey(uid: string): string {
  return `zedvevo_likes_v1_${uid}`;
}

function readLocalLikes(uid: string): UnifiedLike[] {
  try {
    const raw = localStorage.getItem(getLocalLikesKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UnifiedLike[]) : [];
  } catch {
    return [];
  }
}

function writeLocalLikes(uid: string, items: UnifiedLike[]): void {
  try {
    localStorage.setItem(getLocalLikesKey(uid), JSON.stringify(items.slice(0, 500)));
  } catch {
    // Ignore storage quota error
  }
}

function getLocalStreamHistoryKey(uid: string): string {
  return `zedvevo_stream_history_v1_${uid}`;
}

function readLocalStreamingHistory(uid: string): StreamingHistoryEntry[] {
  try {
    const raw = localStorage.getItem(getLocalStreamHistoryKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StreamingHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStreamingHistory(uid: string, items: StreamingHistoryEntry[]): void {
  try {
    localStorage.setItem(getLocalStreamHistoryKey(uid), JSON.stringify(items.slice(0, 120)));
  } catch {
    // Ignore storage quota error
  }
}

type ServerEngagementBucket = 'song' | 'video' | 'album' | 'podcast' | 'podcast_episode' | 'feed' | 'fb_post';
interface ServerEngagementEntry {
  plays?: number;
  views?: number;
  downloads?: number;
  likes?: number;
  commentsCount?: number;
  adminPlaysOverride?: boolean;
  adminViewsOverride?: boolean;
  adminOverride?: boolean;
}
type ServerEngagementCounts = Partial<Record<ServerEngagementBucket, Record<string, ServerEngagementEntry>>>;

// Stores the first raw base like count seen for each item so applying the server likes delta is idempotent
// across React StrictMode remounts, realtime merges, and overlapping hydration calls.
const engagementBaseLikes = new Map<string, number>();

function applyServerLikesDelta(bucket: ServerEngagementBucket, id: string, currentLikes: number, serverDelta: number): number {
  const key = `${bucket}:${id}`;
  if (!engagementBaseLikes.has(key)) {
    engagementBaseLikes.set(key, Number.isFinite(currentLikes) ? currentLikes : 0);
  }
  const base = engagementBaseLikes.get(key) ?? currentLikes;
  return Math.max(0, base + serverDelta);
}

async function sendEngagementMetric(payload: {
  targetType: ServerEngagementBucket;
  targetId: string;
  action: 'play' | 'view' | 'like' | 'unlike' | 'download' | 'comment';
  baseCount?: number;
  comment?: FeedComment;
}): Promise<ServerEngagementEntry | null> {
  try {
    const res = await fetch('/api/metrics/engagement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { ok?: boolean; entry?: ServerEngagementEntry } | null;
    return data?.entry || null;
  } catch {
    return null;
  }
}

async function fetchServerComments(postId: string, kind: 'feed' | 'fb_post'): Promise<FeedComment[]> {
  try {
    const res = await fetch(
      `/api/metrics/comments/${encodeURIComponent(postId)}?kind=${kind}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as { comments?: FeedComment[] } | null;
    return Array.isArray(data?.comments) ? data!.comments! : [];
  } catch {
    return [];
  }
}

function mergeCommentsById(a: FeedComment[], b: FeedComment[]): FeedComment[] {
  const map = new Map<string, FeedComment>();
  for (const item of [...a, ...b]) {
    if (item?.id) map.set(item.id, item);
  }
  return Array.from(map.values()).sort((x, y) => toMillis(x.createdAt) - toMillis(y.createdAt));
}

function buildImmediateFallbackProfile(user: User, cachedProfiles: PublicProfile[]): PublicProfile {
  const fromCatalog = cachedProfiles.find((p) => p.uid === user.uid);
  if (fromCatalog) return fromCatalog;

  let draft: PendingRegistrationDraft | null = null;
  try {
    const raw = localStorage.getItem('zedvevo_pending_reg');
    if (raw) {
      const parsed = JSON.parse(raw) as PendingRegistrationDraft;
      if (parsed && parsed.uid === user.uid) {
        draft = parsed;
      }
    }
  } catch {
    draft = null;
  }

  return {
    uid: user.uid,
    displayName:
      draft?.artistName ||
      draft?.fullName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'Zedvevo Member',
    role: draft?.role || 'listener',
    avatarUrl: draft?.avatarUrl || user.photoURL || '',
    bio: draft?.bio || '',
    genre: draft?.genre || '',
    country: draft?.country || '',
    city: draft?.city || '',
    verified: false,
    followersCount: 0,
    followingCount: 0,
  };
}

function readVideoPrefsLocal(): UserVideoPreferences {
  try {
    const raw = localStorage.getItem(VIDEO_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_VIDEO_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserVideoPreferences>;
    return { ...DEFAULT_USER_VIDEO_PREFS, ...parsed };
  } catch {
    return DEFAULT_USER_VIDEO_PREFS;
  }
}

function readGuestWatchHistoryLocal(): WatchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(GUEST_WATCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WatchHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

function readRecentYtRecs(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_YT_RECS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecentYtRecs(ids: string[]): void {
  try {
    localStorage.setItem(RECENT_YT_RECS_KEY, JSON.stringify(ids.slice(0, 45)));
  } catch {
    // Ignore storage quota errors
  }
}

const DEFAULT_JINGLE_SETTINGS: JingleSettings = {
  enabled: true,
  jingleUrl: '',
  jingleName: 'No official jingle configured',
  position: 'beginning',
  offsetSec: 0,
  volume: 0.9,
  rotationMode: 'random',
  jingles: [],
};

const DEFAULT_AWARD_SETTINGS: AwardSettings = {
  id: 'global',
  defaultNominationFeeZmw: 20,
  defaultVotePriceZmw: 5,
  currency: 'ZMW',
  allowFreeNominationsDefault: false,
  allowFreeVotingDefault: false,
};

interface PendingRegistrationDraft {
  uid: string;
  fullName: string;
  role: AccountRole;
  artistName: string;
  genre: string;
  country: string;
  city: string;
  bio: string;
  avatarUrl: string;
}

interface PendingOAuthDraft {
  fullName?: string;
  role: AccountRole;
  artistName?: string;
  genre?: string;
  country?: string;
  city?: string;
  bio?: string;
  createdAt: number;
}

const PENDING_OAUTH_REG_KEY = 'zedvevo_pending_oauth_reg';
const PENDING_OAUTH_MAX_AGE_MS = 30 * 60 * 1000;

function readPendingOAuthDraft(): PendingOAuthDraft | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(PENDING_OAUTH_REG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingOAuthDraft;
    if (!parsed || typeof parsed !== 'object' || !parsed.role) return null;
    if (!parsed.createdAt || Date.now() - parsed.createdAt > PENDING_OAUTH_MAX_AGE_MS) {
      window.localStorage.removeItem(PENDING_OAUTH_REG_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface ZedvevoContextType {
  authReady: boolean;
  authVerifying: boolean;
  firebaseUser: User | null;
  isAuthModalOpen: boolean;
  authModalMode: 'login' | 'register' | 'recovery' | 'google_onboarding';
  authModalError: string;
  clearAuthModalError: () => void;
  openAuthModal: (mode?: 'login' | 'register' | 'recovery' | 'google_onboarding') => void;
  closeAuthModal: () => void;
  currentProfile: PublicProfile | null;
  currentPrivateUser: UserPrivate | null;
  isAdmin: boolean;
  loadingCatalog: boolean;

  profiles: PublicProfile[];
  artistProfiles: ArtistProfile[];
  allUsers: UserPrivate[];
  tracks: MusicTrack[];
  myTracks: MusicTrack[];
  allTracksAdmin: MusicTrack[];
  albums: AlbumItem[];
  myAlbums: AlbumItem[];
  playlists: PlaylistItem[];
  myPlaylists: PlaylistItem[];
  videos: VideoItem[];
  myVideos: VideoItem[];
  feedPosts: FeedPost[];

  // Podcasts by Zedvevo
  podcasts: PodcastShow[];
  podcastEpisodes: PodcastEpisode[];
  allPodcastsAdmin: PodcastShow[];
  allEpisodesAdmin: PodcastEpisode[];
  recentEpisodeIds: string[];

  // Weekly Top 5 Songs
  weeklyTop5: WeeklyTopSongEntry[];
  computedWeeklyRankings: WeeklyTopSongEntry[];
  weeklyPeriodInfo: { periodId: string; weekStart: string; weekEnd: string };

  // Centralized Official @ZedvevoVideos State
  officialYouTubeStatus: OfficialYouTubeStatus | null;
  officialZedvevoVideos: YouTubeChannelVideo[];
  loadingOfficialVideos: boolean;
  youtubeUploadJobs: YouTubeUploadJob[];
  youtubeUploadHistory: YouTubeUploadHistoryEntry[];

  // Ads & Analytics
  advertisements: AdvertisementItem[];
  adAnalyticsEvents: AdvertisementAnalyticEvent[];
  ads: AdCampaign[];
  heroBanners: HeroBanner[];

  notifications: NotificationItem[];
  payments: PaymentRecord[];
  uploadRecords: UploadRecord[];
  uploadPayments: UploadPayment[];
  uploadProcessingJobs: UploadProcessingJob[];
  withdrawals: WithdrawalRequest[];
  adminSettings: AdminSettings;
  siteMetrics: SiteMetrics;
  jingleSettings: JingleSettings;
  audioProcessingJobs: AudioProcessingJob[];
  downloadRecords: DownloadRecord[];
  streamingHistory: StreamingHistoryEntry[];
  watchHistory: WatchHistoryEntry[];
  likedVideoIds: Set<string>;
  dislikedVideoIds: Set<string>;
  savedVideoIds: Set<string>;
  likedVideoBookmarks: VideoBookmark[];
  dislikedVideoBookmarks: VideoBookmark[];
  savedVideoBookmarks: VideoBookmark[];
  userVideoPreferences: UserVideoPreferences;
  savedPostIds: Set<string>;
  reports: ContentReport[];
  adminLogs: AdminLog[];
  activityLogs: ActivityLog[];
  adminsList: AdminRecord[];
  downloadProgress: Record<string, number>;
  recentTrackIds: string[];

  // Deep-link route target from /video/:slug, /post/:slug, /song/:slug, /podcast/:slug, /episode/:slug, /artist/:slug, /profile/:slug, /nominee/:slug, /awards
  sharedRoutePostId: string | null;
  sharedRouteTab:
    | 'feed'
    | 'music'
    | 'videos'
    | 'awards'
    | 'podcasts'
    | 'artists'
    | 'upload'
    | 'artist_dashboard'
    | 'library'
    | 'video_download'
    | 'profile'
    | 'routenote'
    | 'contribute'
    | 'admin_dashboard'
    | null;
  sharedRouteEntity: { type: ShareContentType; id: string } | null;
  clearSharedRoute: () => void;

  // Local Awards State
  awardsCampaigns: AwardsCampaign[];
  awardCategories: AwardCategory[];
  awardNominees: AwardNominee[];
  awardSettings: AwardSettings;
  awardRegistrations: AwardRegistration[];
  awardVotes: AwardVote[];
  awardTransactions: AwardTransaction[];

  // Public video discovery / cinema player
  youtubeDiscoverVideos: YouTubeChannelVideo[];
  loadingYouTubeDiscover: boolean;
  loadingMoreYouTubeDiscover: boolean;
  youtubeDiscoverHasMore: boolean;
  youtubeDiscoverQuery: string;
  youtubeDiscoverError: string;
  selectedPlayVideo: { kind: 'zedvevo'; id: string } | { kind: 'youtube'; video: YouTubeChannelVideo } | null;
  socialConnections: SocialConnection[];
  integrationsStatus: IntegrationStatus | null;

  // Social & Unified Likes
  followedArtistIds: Set<string>;
  likedTrackIds: Set<string>;
  likedAlbumIds: Set<string>;
  likedVideoItemIds: Set<string>;
  likedPodcastIds: Set<string>;
  likedEpisodeIds: Set<string>;
  likedFeedIds: Set<string>;
  unifiedLikes: UnifiedLike[];

  // Audio player state (Music + Podcasts)
  currentTrack: MusicTrack | null;
  isPlaying: boolean;
  playbackPhase: 'idle' | 'jingle' | 'song';
  activeJingleTitle: string;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
  queue: MusicTrack[];
  playerMode: 'mini' | 'expanded' | 'hidden';
  shuffle: boolean;
  repeat: boolean;
  playbackError: string | null;
  clearPlaybackError: () => void;

  // Auth & Profile
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: (oauthDraft?: {
    role?: AccountRole;
    fullName?: string;
    artistName?: string;
    genre?: string;
    country?: string;
    city?: string;
    bio?: string;
  }) => Promise<void>;
  completeGoogleOnboarding: (params: {
    role: AccountRole;
    displayName?: string;
    artistName?: string;
    genre?: string;
    country?: string;
    city?: string;
    bio?: string;
  }) => Promise<void>;
  signUpWithEmail: (params: {
    email: string;
    password: string;
    fullName: string;
    role: AccountRole;
    artistName?: string;
    genre?: string;
    country?: string;
    city?: string;
    bio?: string;
    photoFile?: File | null;
  }) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resetPasswordFromRecovery: (newPassword: string) => Promise<void>;
  setOrUpdateAccountPassword: (newPassword: string, currentPassword?: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  updateMyAccountRole: (role: AccountRole) => Promise<void>;
  updateMyProfile: (
    updates: Partial<
      Pick<
        PublicProfile,
        'displayName' | 'username' | 'bio' | 'location' | 'country' | 'city' | 'genre' | 'avatarUrl' | 'coverUrl' | 'contactEmail' | 'contactPhone' | 'socialLinks' | 'youtubeChannelUrl' | 'youtubeChannelId'
      >
    >
  ) => Promise<void>;
  changeUserEmailSecurely: (newEmail: string, currentPassword?: string) => Promise<string>;
  recordActivityLog: (params: {
    actionType: ActivityActionType;
    affectedRecordId: string;
    targetType?: string;
    previousValues?: unknown;
    newValues?: unknown;
    details?: string;
    userId?: string;
  }) => Promise<void>;

  // Player controls
  playTrack: (track: MusicTrack, queueList?: MusicTrack[]) => void;
  playPodcastEpisode: (episode: PodcastEpisode, queueEpisodes?: PodcastEpisode[]) => void;
  togglePlay: () => void;
  pauseAudioPlayback: () => void;
  closePlayer: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  seekTo: (time: number) => void;
  skipSeconds: (delta: number) => void;
  setVolumeLevel: (vol: number) => void;
  setPlaybackRateLevel: (rate: number) => void;
  setPlayerMode: (mode: 'mini' | 'expanded' | 'hidden') => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  addToQueue: (track: MusicTrack) => void;
  removeFromQueue: (trackId: string) => void;
  clearQueue: () => void;

  // Media, Albums, Playlists & Community Actions
  assignJingleForUpload: () => JingleItem | null;
  uploadTrackRecord: (data: {
    title: string;
    artistName?: string;
    genre: string;
    featuring?: string;
    producer?: string;
    album?: string;
    albumId?: string;
    duration: string;
    durationSec: number;
    coverUrl: string;
    originalCoverUrl?: string;
    ogImageUrl?: string;
    mobileThumbnailUrl?: string;
    thumbnailVariants?: ThumbnailVariants;
    imageAlt?: string;
    seoTitle?: string;
    seoDescription?: string;
    publicUrl?: string;
    audioUrl: string;
    originalAudioUrl?: string;
    brandedAudioUrl?: string;
    jingleApplied?: boolean;
    jingleStatus?: 'completed' | 'pending_jingle' | 'none';
    jingleId?: string;
    jingleUrl?: string;
    jingleTitle?: string;
    audioHash?: string;
    downloadPermitted?: boolean;
    lyrics?: string;
    description?: string;
    isPublished: boolean;
    uploadAuthToken?: string;
    paymentReference?: string;
  }) => Promise<string>;
  deleteTrack: (trackId: string) => Promise<void>;
  updateTrackDetails: (
    trackId: string,
    updates: Partial<
      Pick<
        MusicTrack,
        | 'title'
        | 'artistId'
        | 'artistName'
        | 'featuring'
        | 'producer'
        | 'album'
        | 'albumId'
        | 'genre'
        | 'coverUrl'
        | 'originalCoverUrl'
        | 'audioUrl'
        | 'originalAudioUrl'
        | 'brandedAudioUrl'
        | 'ogImageUrl'
        | 'mobileThumbnailUrl'
        | 'thumbnailVariants'
        | 'imageAlt'
        | 'seoTitle'
        | 'seoDescription'
        | 'publicUrl'
        | 'lyrics'
        | 'description'
        | 'downloadPermitted'
        | 'isPublished'
      >
    >
  ) => Promise<void>;
  createAlbum: (data: {
    title: string;
    coverUrl: string;
    ogImageUrl?: string;
    mobileThumbnailUrl?: string;
    thumbnailVariants?: ThumbnailVariants;
    imageAlt?: string;
    genre: string;
    releaseDate: string;
    description?: string;
    trackIds?: string[];
    isPublished: boolean;
  }) => Promise<string>;
  deleteAlbum: (albumId: string) => Promise<void>;
  createPlaylist: (data: {
    title: string;
    description?: string;
    coverUrl?: string;
    trackIds?: string[];
    isPublic?: boolean;
  }) => Promise<string>;
  addTrackToPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;

  uploadVideoRecord: (data: {
    title: string;
    artistName?: string;
    thumbnailUrl: string;
    ogImageUrl?: string;
    mobileThumbnailUrl?: string;
    thumbnailVariants?: ThumbnailVariants;
    imageAlt?: string;
    seoTitle?: string;
    seoDescription?: string;
    publicUrl?: string;
    videoUrl?: string;
    youtubeId?: string;
    sourceType: 'device' | 'youtube';
    category: 'music' | 'interview' | 'documentary' | 'short' | 'live';
    duration?: string;
    description?: string;
    channelName?: string;
    fileHash?: string;
    uploadAuthToken?: string;
    paymentReference?: string;
  }) => Promise<string>;
  updateVideoDetails: (
    videoId: string,
    updates: Partial<
      Pick<
        VideoItem,
        | 'title'
        | 'thumbnailUrl'
        | 'ogImageUrl'
        | 'mobileThumbnailUrl'
        | 'thumbnailVariants'
        | 'imageAlt'
        | 'seoTitle'
        | 'seoDescription'
        | 'publicUrl'
        | 'category'
        | 'description'
        | 'channelName'
        | 'downloadPermitted'
        | 'isPublished'
      >
    >
  ) => Promise<void>;
  createFeedPost: (data: {
    content: string;
    mediaUrl?: string;
    mediaType: 'none' | 'image' | 'video' | 'track';
    trackId?: string;
    isSponsored?: boolean;
  }) => Promise<void>;
  fetchPostComments: (postId: string) => Promise<FeedComment[]>;
  addPostComment: (
    postId: string,
    content: string,
    replyTo?: { parentCommentId?: string; replyToUserName?: string; replyToUserId?: string }
  ) => Promise<void>;
  toggleSavePost: (postId: string) => Promise<void>;
  fetchVideoComments: (videoId: string) => Promise<VideoComment[]>;
  addVideoComment: (
    videoId: string,
    content: string,
    replyTo?: { parentCommentId?: string; replyToUserName?: string; replyToUserId?: string }
  ) => Promise<void>;
  shareContent: (params: {
    type: ShareContentType;
    id: string;
    slug?: string;
    title: string;
    description?: string;
    imageUrl?: string;
    ogImageUrl?: string;
    imageAlt?: string;
    authorName?: string;
    featuring?: string;
    categoryName?: string;
    views?: number;
    plays?: number;
    youtubeId?: string;
    targetUserId?: string;
  }) => Promise<{ url: string; method: 'native' | 'clipboard' }>;
  submitContentReport: (params: {
    targetType: ContentReport['targetType'];
    targetId: string;
    targetTitle?: string;
    reason: string;
    details?: string;
  }) => Promise<void>;
  labelAddManagedArtist: (artistUid: string) => Promise<void>;
  labelRemoveManagedArtist: (artistUid: string) => Promise<void>;

  toggleFollowArtist: (artistId: string) => Promise<void>;
  fetchProfileFollowers: (uid: string) => Promise<PublicProfile[]>;
  fetchProfileFollowing: (uid: string) => Promise<PublicProfile[]>;
  toggleLikeItem: (
    targetType: LikeTargetType,
    targetId: string,
    meta?: { title?: string; subtitle?: string; imageUrl?: string }
  ) => Promise<void>;
  likeTrack: (trackId: string) => Promise<void>;
  recordTrackDownload: (track: MusicTrack) => Promise<void>;
  likeVideo: (videoId: string) => Promise<void>;
  toggleLikeVideoBookmark: (target: {
    videoId: string;
    youtubeId?: string;
    title: string;
    artistName: string;
    thumbnailUrl: string;
    zedvevoVideoId?: string;
  }) => Promise<void>;
  toggleDislikeVideoBookmark: (target: {
    videoId: string;
    youtubeId?: string;
    title: string;
    artistName: string;
    thumbnailUrl: string;
    zedvevoVideoId?: string;
  }) => Promise<void>;
  toggleSaveVideoBookmark: (target: {
    videoId: string;
    youtubeId?: string;
    title: string;
    artistName: string;
    thumbnailUrl: string;
  }) => Promise<void>;
  updateUserVideoPreferences: (updates: Partial<UserVideoPreferences>) => Promise<void>;
  toggleVideoChannelNotification: (channelKey: string) => Promise<boolean>;
  downloadVideoMedia: (params: {
    videoId: string;
    title: string;
    artistName: string;
    fileUrl?: string;
    format: 'mp4' | 'mp3';
    downloadPermitted?: boolean;
    isYouTube?: boolean;
    authorizedUrl?: string;
  }) => Promise<void>;
  downloadCenterTarget: DownloadCenterTarget | null;
  openDownloadCenter: (target: DownloadCenterTarget) => void;
  closeDownloadCenter: () => void;
  recordCompletedDownloadMetadata: (payload: {
    mediaId: string;
    mediaType: 'song' | 'video';
    title: string;
    artistName: string;
    audioUrl: string;
    format: DownloadFormatOption;
    fileSize?: number;
    quality?: string;
    jobId?: string;
    expiresAt?: string;
  }) => Promise<void>;
  facebookShareTarget: FacebookShareTarget | null;
  openFacebookShare: (target: FacebookShareTarget) => void;
  closeFacebookShare: () => void;
  buildPublicShareLink: (type: ShareContentType, slugOrId?: string) => string;
  metaPublicConfig: MetaPublicConfig | null;
  recordVideoWatch: (
    target: { kind: 'zedvevo'; id: string; progressSec?: number } | { kind: 'youtube'; video: YouTubeChannelVideo; progressSec?: number }
  ) => void;
  recordVideoView: (videoId: string) => Promise<void>;
  likePost: (postId: string) => Promise<void>;
  fbEngagementByPost: Record<string, { likesCount: number; commentsCount: number }>;
  likeFacebookPost: (post: FacebookFeedPost) => Promise<void>;
  fetchFacebookPostComments: (postId: string) => Promise<FeedComment[]>;
  addFacebookPostComment: (
    postId: string,
    content: string,
    replyTo?: { parentCommentId?: string; replyToUserName?: string; replyToUserId?: string }
  ) => Promise<void>;

  // Financial & Centralized Video Publishing
  createUploadRecord: (params: {
    id: string;
    uploadType: 'song' | 'video';
    title: string;
    status: 'draft' | 'awaiting_payment' | 'paid' | 'processing' | 'published' | 'failed';
    feeZmw?: number;
    paymentReference?: string;
    contentId?: string;
    errorMessage?: string;
  }) => Promise<void>;
  createOrUpdateUploadPayment: (params: {
    uploadId: string;
    uploadType: 'song' | 'video';
    title?: string;
    paymentMethod: MobileMoneyNetwork;
    phoneNumber: string;
    paymentReference: string;
    providerTransactionId?: string;
    amount?: number;
    status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
    workflowStatus?: 'PENDING_PAYMENT' | 'PAYMENT_FAILED' | 'PAYMENT_SUCCESSFUL' | 'UPLOAD_PROCESSING' | 'UPLOAD_COMPLETED' | 'UPLOAD_FAILED';
    failureReason?: string;
    statusMessage?: string;
    uploadAuthProof?: string;
    verifiedAt?: string;
    contentId?: string;
    uploadProgress?: number;
  }) => Promise<void>;
  saveUploadProcessingJob: (params: {
    id: string;
    uploadId: string;
    uploadType: 'song' | 'video';
    title?: string;
    paymentReference?: string;
    status: 'queued' | 'processing' | 'completed' | 'failed';
    message?: string;
  }) => Promise<void>;
  initiateLipilaPayment: (params: {
    type: 'subscription' | 'song_publish';
    trackId?: string;
    method: string;
    phoneNumber: string;
  }) => Promise<{ status: string; message: string }>;
  requestWithdrawal: (
    amount: number,
    method: 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Kwacha' | 'Bank Transfer',
    accountDetails: string
  ) => Promise<void>;
  refreshOfficialYouTubeStatus: () => Promise<OfficialYouTubeStatus>;
  refreshIntegrationsStatus: () => Promise<void>;
  syncYouTubeApisRealtime: () => Promise<void>;
  fetchOfficialChannelVideos: (refresh?: boolean) => Promise<YouTubeChannelVideo[]>;
  searchYouTubeDiscover: (
    queryText?: string,
    refresh?: boolean,
    options?: { random?: boolean; append?: boolean; pageToken?: string }
  ) => Promise<YouTubeChannelVideo[]>;
  loadMoreYouTubeDiscover: () => Promise<YouTubeChannelVideo[]>;
  openVideoInPlayer: (target: { kind: 'zedvevo'; id: string } | { kind: 'youtube'; video: YouTubeChannelVideo } | null) => void;
  clearSelectedPlayVideo: () => void;
  lookupYouTubeVideo: (input: string) => Promise<{
    youtubeId: string;
    title: string;
    description: string;
    channelTitle: string;
    thumbnailUrl: string;
    duration: string;
    viewCount: number;
  }>;
  uploadToCentralZedvevo: (params: {
    file: File;
    thumbnailFile?: File | null;
    title: string;
    artistName?: string;
    description: string;
    privacyStatus: 'public' | 'unlisted' | 'private';
    category: 'music' | 'interview' | 'documentary' | 'short' | 'live';
    customThumbnailUrl?: string;
    duration?: string;
    uploadAuthToken?: string;
    onProgress?: (percent: number) => void;
  }) => Promise<{
    youtubeId: string;
    videoId?: string;
    videoUrl?: string;
    title: string;
    thumbnailUrl: string;
    privacyStatus: string;
    publishedAsDirectStream?: boolean;
    youtubePendingNote?: string;
  }>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;

  // Ad Impression & Click Telemetry
  recordAdImpression: (ad: AdvertisementItem) => Promise<void>;
  recordAdClick: (ad: AdvertisementItem) => Promise<void>;

  // Admin Actions
  refreshSiteMetrics: (force?: boolean) => Promise<void>;
  refreshAdminDashboardData: () => Promise<void>;
  adminUpdateUserAccount: (
    uid: string,
    payload: Omit<Partial<PublicProfile>, 'role'> & {
      role?: UserRole;
      email?: string;
      isSubscribed?: boolean;
      suspended?: boolean;
      propagateArtistName?: boolean;
      isAdmin?: boolean;
    }
  ) => Promise<void>;
  adminUpdateSongFull: (
    trackId: string,
    payload: Partial<MusicTrack> & { cleanupReplacedMedia?: boolean }
  ) => Promise<MusicTrack>;
  adminUpdateVideoFull: (videoId: string, payload: Partial<VideoItem>) => Promise<VideoItem>;
  logAdminAction: (action: string, targetType: string, targetId?: string, details?: string) => Promise<void>;
  adminConnectOfficialYouTube: () => Promise<OfficialYouTubeStatus>;
  adminDisconnectOfficialYouTube: () => Promise<void>;
  adminRetryYouTubeJob: (job: YouTubeUploadJob) => Promise<void>;
  adminToggleTrackPublished: (trackId: string, isPublished: boolean) => Promise<void>;
  adminSetTrackFlags: (
    trackId: string,
    flags: Partial<Pick<MusicTrack, 'featured' | 'editorsPick' | 'exclusive' | 'downloadPermitted' | 'isPublished'>>
  ) => Promise<void>;
  adminSetVideoFlags: (
    videoId: string,
    flags: Partial<Pick<VideoItem, 'featured' | 'recommended' | 'isPublished' | 'downloadPermitted'>>
  ) => Promise<void>;
  adminSetAlbumFeatured: (albumId: string, featured: boolean) => Promise<void>;
  adminSetPlaylistEditorial: (playlistId: string, isEditorial: boolean) => Promise<void>;
  adminDeleteContent: (collectionName: 'musicTracks' | 'videos' | 'feedPosts' | 'albums' | 'playlists', id: string) => Promise<void>;
  adminVerifyArtist: (uid: string, verified: boolean) => Promise<void>;
  adminSetProfileFeatured: (uid: string, featured: boolean) => Promise<void>;
  adminUpdateProfileMedia: (uid: string, media: { avatarUrl?: string; coverUrl?: string }) => Promise<void>;
  adminSetUserSuspended: (uid: string, suspended: boolean) => Promise<void>;
  adminSetUserRole: (uid: string, role: AccountRole) => Promise<void>;
  adminGrantAdminAccess: (uid: string, email: string) => Promise<void>;
  adminRevokeAdminAccess: (uid: string) => Promise<void>;
  adminResolveReport: (reportId: string, status: ContentReport['status'], moderatorNotes?: string) => Promise<void>;
  adminDeleteFeedComment: (postId: string, commentId: string) => Promise<void>;
  adminDeleteVideoComment: (videoId: string, commentId: string) => Promise<void>;
  adminBroadcastNotification: (title: string, message: string, targetUserId?: string) => Promise<void>;
  adminSaveJingleSettings: (settings: Partial<JingleSettings>) => Promise<void>;
  adminDeleteJingle: (jingleId: string) => Promise<void>;
  adminReprocessTrackJingle: (track: MusicTrack, overrideSettings?: Partial<JingleSettings>) => Promise<JingleProcessingResult>;
  adminCreateHeroBanner: (data: {
    title: string;
    subtitle: string;
    badge: string;
    imageUrl: string;
    targetTab: 'home' | 'music' | 'videos' | 'podcasts' | 'feed' | 'awards';
  }) => Promise<void>;
  adminUpdateHeroBanner: (
    id: string,
    updates: Partial<Pick<HeroBanner, 'title' | 'subtitle' | 'badge' | 'imageUrl' | 'targetTab' | 'active'>>
  ) => Promise<void>;
  adminDeleteHeroBanner: (id: string) => Promise<void>;
  adminCreateAdCampaign: (data: {
    title: string;
    provider: 'Adsterra' | 'Google AdSense' | 'Direct';
    placement: AdvertisementPlacement;
    imageUrl?: string;
    targetUrl?: string;
  }) => Promise<void>;
  adminToggleAd: (adId: string, active: boolean) => Promise<void>;
  adminCreateAdvertisement: (data: {
    title: string;
    description?: string;
    provider: AdProvider;
    mediaType: 'image' | 'video' | 'html' | 'script';
    adFormat?: AdvertisementFormat;
    publisherId?: string;
    zoneId?: string;
    adCode?: string;
    imageUrl?: string;
    videoUrl?: string;
    targetUrl?: string;
    placement: AdvertisementPlacement;
    targetSections?: string[];
    priority?: number;
    deviceTargeting?: DeviceTargeting;
    startDate?: string;
    endDate?: string;
    frequencyHours?: number;
    maxImpressionsPerSession?: number;
  }) => Promise<void>;
  adminUpdateAdvertisement: (adId: string, updates: Partial<AdvertisementItem>) => Promise<void>;
  adminToggleAdvertisement: (adId: string, active: boolean) => Promise<void>;
  adminDeleteAdvertisement: (adId: string) => Promise<void>;
  adminCreatePodcast: (data: {
    title: string;
    hostName: string;
    hostBio?: string;
    hostAvatarUrl?: string;
    description?: string;
    coverUrl: string;
    category: string;
    featured?: boolean;
    exclusive?: boolean;
    isPublished: boolean;
    scheduledAt?: string;
  }) => Promise<string>;
  adminUpdatePodcast: (podcastId: string, updates: Partial<PodcastShow>) => Promise<void>;
  adminDeletePodcast: (podcastId: string) => Promise<void>;
  adminCreatePodcastEpisode: (data: {
    podcastId: string;
    title: string;
    description?: string;
    audioUrl: string;
    coverUrl?: string;
    duration: string;
    durationSec: number;
    episodeNumber?: number;
    featured?: boolean;
    exclusive?: boolean;
    isPublished: boolean;
    scheduledAt?: string;
  }) => Promise<string>;
  adminUpdatePodcastEpisode: (episodeId: string, updates: Partial<PodcastEpisode>) => Promise<void>;
  adminDeletePodcastEpisode: (episodeId: string) => Promise<void>;
  adminPublishPodcastAnnouncement: (announcementText: string, podcastTitle?: string) => Promise<void>;
  adminSaveWeeklyTop5: (entries: WeeklyTopSongEntry[]) => Promise<void>;
  adminSaveSettings: (settings: Partial<AdminSettings> & { _explicitClearFields?: string[] }) => Promise<void>;
  adminUpdatePaymentStatus: (
    paymentId: string,
    status: 'verified' | 'failed' | 'refunded',
    userId: string,
    type: 'subscription' | 'song_publish',
    trackId?: string
  ) => Promise<void>;
  adminUpdateWithdrawalStatus: (withdrawalId: string, status: 'processing' | 'paid' | 'rejected') => Promise<void>;

  // Local Awards Admin Actions
  adminSaveAwardsCampaign: (data: Partial<AwardsCampaign> & { title: string }) => Promise<string>;
  adminSetCampaignStatus: (campaignId: string, status: AwardsCampaign['status']) => Promise<void>;
  adminSetCampaignNominationsOpen: (campaignId: string, open: boolean) => Promise<void>;
  adminUpdateArtistProfile: (
    uid: string,
    updates: Partial<PublicProfile>
  ) => Promise<{ updatedTracks: number; updatedAlbums: number; updatedVideos: number }>;
  adminCreateArtistProfile: (data: {
    displayName: string;
    username?: string;
    genre?: string;
    city?: string;
    country?: string;
    bio?: string;
    avatarUrl?: string;
    coverUrl?: string;
    verified?: boolean;
    featured?: boolean;
  }) => Promise<string>;
  adminDeleteArtistProfile: (uid: string) => Promise<void>;
  adminDeleteAwardsCampaign: (campaignId: string) => Promise<void>;
  adminSaveAwardCategory: (data: Partial<AwardCategory> & { campaignId: string; name: string }) => Promise<string>;
  adminDeleteAwardCategory: (categoryId: string) => Promise<void>;
  adminSaveAwardNominee: (data: Partial<AwardNominee> & { campaignId: string; categoryId: string; name: string }) => Promise<string>;
  adminSetAwardNomineeStatus: (nomineeId: string, status: AwardNominee['status']) => Promise<void>;
  adminAdjustAwardNomineeVotes: (nomineeId: string, voteCount: number) => Promise<void>;
  adminCastAwardVote: (params: {
    campaignId: string;
    categoryId: string;
    nomineeId: string;
    voteQuantity: number;
  }) => Promise<{ paymentReference: string; nextVoteCount: number }>;
  adminDeleteAwardNominee: (nomineeId: string) => Promise<void>;
  adminAnnounceAwardWinners: (campaignId: string, categoryWinnersMap?: Record<string, string>) => Promise<void>;
  adminSaveAwardSettings: (updates: Partial<AwardSettings>) => Promise<void>;

  // Supabase Realtime & Sync
  supabaseRealtimeStatus: SupabaseRealtimeStatus;
  supabaseAutoSyncStatus: {
    state: 'idle' | 'syncing' | 'synced' | 'error';
    lastSyncedAt: string | null;
    lastPushedCount: number;
    error: string | null;
  };
  buildSupabaseSnapshot: () => Partial<Record<SupabaseTableName, Record<string, unknown>[]>>;
}

const ZedvevoContext = createContext<ZedvevoContextType | undefined>(undefined);

export const ZedvevoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialCacheRef = useRef<CachedCatalogSnapshot | null>(null);
  if (initialCacheRef.current === null) {
    initialCacheRef.current = readCatalogCache();
  }
  const bootCatalogRef = useRef<BootCatalogPayload | null | undefined>(undefined);
  if (bootCatalogRef.current === undefined) {
    bootCatalogRef.current = readBootCatalog();
  }
  const cachedInit = initialCacheRef.current;
  const bootInit = bootCatalogRef.current;
  const bootSettingsById = new Map<string, Record<string, unknown>>();
  if (Array.isArray(bootInit?.appSettings)) {
    for (const row of bootInit.appSettings) {
      const rid = String(row?.id || '');
      if (rid) bootSettingsById.set(rid, row);
    }
  }
  const bootAdminSettings = bootSettingsById.get('admin_settings') as Partial<AdminSettings> | undefined;
  const bootJingleSettings = bootSettingsById.get('jingle_settings') as Partial<JingleSettings> | undefined;
  const bootAwardSettings = bootSettingsById.get('award_settings') as Partial<AwardSettings> | undefined;
  const bootSiteMetricsRow = bootSettingsById.get('site_metrics');

  const initialUser = auth.currentUser;
  // Read cached auth profile synchronously on frame 0 even before Firebase Auth finishes restoring from IndexedDB
  const initialAuthCache = initialUser ? readAuthProfileCache(initialUser.uid) : readAuthProfileCache();
  const initialEmailAdmin = Boolean(
    initialUser?.email && SUPER_ADMIN_EMAILS.has(initialUser.email.trim().toLowerCase())
  );
  const pickBootArray = <T,>(bootArr: T[] | undefined, cacheArr: T[] | undefined, tableKey: string): T[] => {
    if (bootInit && Array.isArray(bootArr) && (bootInit.tablesOk?.[tableKey] !== false || bootArr.length > 0)) {
      return bootArr;
    }
    return cacheArr || [];
  };
  const hasAnyBootCatalog = Boolean(
    bootInit &&
      ((bootInit.tracks && bootInit.tracks.length > 0) ||
        (bootInit.videos && bootInit.videos.length > 0) ||
        (bootInit.albums && bootInit.albums.length > 0) ||
        (bootInit.podcasts && bootInit.podcasts.length > 0) ||
        (bootInit.profiles && bootInit.profiles.length > 0) ||
        (bootInit.feedPosts && bootInit.feedPosts.length > 0) ||
        (bootInit.heroBanners && bootInit.heroBanners.length > 0))
  );
  const hasAnyCachedCatalog =
    hasAnyBootCatalog ||
    Boolean(
      (cachedInit.tracks && cachedInit.tracks.length > 0) ||
      (cachedInit.videos && cachedInit.videos.length > 0) ||
      (cachedInit.albums && cachedInit.albums.length > 0) ||
      (cachedInit.podcasts && cachedInit.podcasts.length > 0) ||
      (cachedInit.profiles && cachedInit.profiles.length > 0) ||
      (cachedInit.feedPosts && cachedInit.feedPosts.length > 0) ||
      (cachedInit.heroBanners && cachedInit.heroBanners.length > 0)
    );

  const [authReady, setAuthReady] = useState(Boolean(initialUser || initialAuthCache));
  const [authVerifying, setAuthVerifying] = useState<boolean>(() => hadOAuthCallbackAtBoot());
  const [firebaseUser, setFirebaseUser] = useState<User | null>(initialUser);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'recovery' | 'google_onboarding'>('login');
  const [authModalError, setAuthModalError] = useState('');
  const [currentProfile, setCurrentProfile] = useState<PublicProfile | null>(() => {
    if (initialUser) {
      return initialAuthCache?.profile || buildImmediateFallbackProfile(initialUser, pickBootArray(bootInit?.profiles, cachedInit.profiles, 'profiles'));
    }
    return initialAuthCache?.profile || null;
  });
  const [currentPrivateUser, setCurrentPrivateUser] = useState<UserPrivate | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(
    initialEmailAdmin || Boolean(initialAuthCache?.isAdmin)
  );
  const [loadingCatalog, setLoadingCatalog] = useState(!hasAnyCachedCatalog);

  const [profiles, setProfiles] = useState<PublicProfile[]>(() => pickBootArray(bootInit?.profiles, cachedInit.profiles, 'profiles'));
  const [artistProfiles, setArtistProfiles] = useState<ArtistProfile[]>(() => pickBootArray(bootInit?.artistProfiles, cachedInit.artistProfiles, 'artistProfiles'));
  const [allUsers, setAllUsers] = useState<UserPrivate[]>([]);
  const [rawPublicTracks, setRawPublicTracks] = useState<MusicTrack[]>(() => pickBootArray(bootInit?.tracks, cachedInit.tracks, 'tracks'));
  const [myTracks, setMyTracks] = useState<MusicTrack[]>([]);
  const [allTracksAdmin, setAllTracksAdmin] = useState<MusicTrack[]>([]);
  const [rawPublicAlbums, setRawPublicAlbums] = useState<AlbumItem[]>(() => pickBootArray(bootInit?.albums, cachedInit.albums, 'albums'));
  const [myAlbums, setMyAlbums] = useState<AlbumItem[]>([]);
  const [rawPublicPlaylists, setRawPublicPlaylists] = useState<PlaylistItem[]>(() => pickBootArray(bootInit?.playlists, cachedInit.playlists, 'playlists'));
  const [myPlaylists, setMyPlaylists] = useState<PlaylistItem[]>([]);
  const [rawPublicVideos, setRawPublicVideos] = useState<VideoItem[]>(() => pickBootArray(bootInit?.videos, cachedInit.videos, 'videos'));
  const [myVideos, setMyVideos] = useState<VideoItem[]>([]);
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>(() => pickBootArray(bootInit?.feedPosts, cachedInit.feedPosts, 'feedPosts'));
  const [fbEngagementByPost, setFbEngagementByPost] = useState<Record<string, { likesCount: number; commentsCount: number }>>({});

  const [rawPodcasts, setRawPodcasts] = useState<PodcastShow[]>(() => pickBootArray(bootInit?.podcasts, cachedInit.podcasts, 'podcasts'));
  const [rawPodcastEpisodes, setRawPodcastEpisodes] = useState<PodcastEpisode[]>(
    () => pickBootArray(bootInit?.podcastEpisodes, cachedInit.podcastEpisodes, 'podcastEpisodes')
  );
  const [weeklyTopSongsStored, setWeeklyTopSongsStored] = useState<WeeklyTopSongEntry[]>(
    () => pickBootArray(bootInit?.weeklyTopSongs, undefined, 'weeklyTopSongs')
  );

  const [officialYouTubeStatus, setOfficialYouTubeStatus] = useState<OfficialYouTubeStatus | null>(null);
  const [officialZedvevoVideos, setOfficialZedvevoVideos] = useState<YouTubeChannelVideo[]>(
    () => cachedInit.officialZedvevoVideos || []
  );
  const [loadingOfficialVideos, setLoadingOfficialVideos] = useState(false);
  const [youtubeUploadJobs, setYoutubeUploadJobs] = useState<YouTubeUploadJob[]>([]);
  const [youtubeUploadHistory, setYoutubeUploadHistory] = useState<YouTubeUploadHistoryEntry[]>([]);
  const [downloadCenterTarget, setDownloadCenterTarget] = useState<DownloadCenterTarget | null>(null);
  const [facebookShareTarget, setFacebookShareTarget] = useState<FacebookShareTarget | null>(null);
  const [metaPublicConfig, setMetaPublicConfig] = useState<MetaPublicConfig | null>(null);

  useEffect(() => {
    let active = true;
    fetchMetaPublicConfig()
      .then((cfg) => {
        if (active && cfg) setMetaPublicConfig(cfg);
      })
      .catch(() => {
        // Non-blocking: Meta integration may be unconfigured
      });
    return () => {
      active = false;
    };
  }, []);

  const [advertisements, setAdvertisements] = useState<AdvertisementItem[]>(
    () => pickBootArray(bootInit?.advertisements, cachedInit.advertisements, 'advertisements')
  );
  const [adAnalyticsEvents, setAdAnalyticsEvents] = useState<AdvertisementAnalyticEvent[]>([]);
  const [ads, setAds] = useState<AdCampaign[]>(() => pickBootArray(bootInit?.ads, undefined, 'ads'));
  const [heroBanners, setHeroBanners] = useState<HeroBanner[]>(() => pickBootArray(bootInit?.heroBanners, cachedInit.heroBanners, 'heroBanners'));
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [uploadRecords, setUploadRecords] = useState<UploadRecord[]>([]);
  const [uploadPayments, setUploadPayments] = useState<UploadPayment[]>([]);
  const [uploadProcessingJobs, setUploadProcessingJobs] = useState<UploadProcessingJob[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [adminSettings, setAdminSettings] = useState<AdminSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...(cachedInit.adminSettings || {}),
    ...(bootAdminSettings || {}),
  }));
  const [serverSiteMetrics, setServerSiteMetrics] = useState<SiteMetrics>(() => {
    const todayKey = new Date().toISOString().split('T')[0];
    if (bootSiteMetricsRow) {
      const dailyViews = bootSiteMetricsRow.dayKey === todayKey ? Math.max(0, Math.floor(Number(bootSiteMetricsRow.dailyViews) || 0)) : 0;
      const uniqueVisitors = Math.max(0, Math.floor(Number(bootSiteMetricsRow.uniqueVisitors ?? bootSiteMetricsRow.registeredVisitors) || 0));
      return {
        id: 'global',
        totalViews: Math.max(0, Math.floor(Number(bootSiteMetricsRow.totalViews) || 0)),
        dailyViews,
        yesterdayViews: Math.max(0, Math.floor(Number(bootSiteMetricsRow.yesterdayViews) || 0)),
        weeklyViews: Math.max(0, Math.floor(Number(bootSiteMetricsRow.weeklyViews ?? dailyViews) || 0)),
        monthlyViews: Math.max(0, Math.floor(Number(bootSiteMetricsRow.monthlyViews ?? dailyViews) || 0)),
        registeredVisitors: uniqueVisitors,
        uniqueVisitors,
        activeVisitors: Math.max(0, Math.floor(Number(bootSiteMetricsRow.activeVisitors) || 0)),
        dayKey: todayKey,
        updatedAt: typeof bootSiteMetricsRow.updatedAt === 'string' ? bootSiteMetricsRow.updatedAt : new Date().toISOString(),
      };
    }
    return {
      id: 'global',
      totalViews: 0,
      dailyViews: 0,
      dayKey: todayKey,
      activeVisitors: 0,
    };
  });
  const [jingleSettings, setJingleSettings] = useState<JingleSettings>(() => ({
    ...DEFAULT_JINGLE_SETTINGS,
    ...(bootJingleSettings || {}),
  }));
  const [audioProcessingJobs, setAudioProcessingJobs] = useState<AudioProcessingJob[]>([]);
  const [downloadRecords, setDownloadRecords] = useState<DownloadRecord[]>([]);
  const [streamingHistory, setStreamingHistory] = useState<StreamingHistoryEntry[]>(() =>
    readLocalStreamingHistory('guest')
  );
  const [watchHistory, setWatchHistory] = useState<WatchHistoryEntry[]>(() => readGuestWatchHistoryLocal());
  const [likedVideoBookmarks, setLikedVideoBookmarks] = useState<VideoBookmark[]>([]);
  const [dislikedVideoBookmarks, setDislikedVideoBookmarks] = useState<VideoBookmark[]>([]);
  const [savedVideoBookmarks, setSavedVideoBookmarks] = useState<VideoBookmark[]>([]);
  const [userVideoPreferences, setUserVideoPreferences] = useState<UserVideoPreferences>(() =>
    readVideoPrefsLocal()
  );
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [sharedRoutePostId, setSharedRoutePostId] = useState<string | null>(null);
  const [sharedRouteTab, setSharedRouteTab] = useState<
    | 'feed'
    | 'music'
    | 'videos'
    | 'awards'
    | 'podcasts'
    | 'artists'
    | 'upload'
    | 'artist_dashboard'
    | 'library'
    | 'video_download'
    | 'profile'
    | 'routenote'
    | 'contribute'
    | 'admin_dashboard'
    | null
  >(null);
  const [sharedRouteEntity, setSharedRouteEntity] = useState<{ type: ShareContentType; id: string } | null>(null);
  const [awardsCampaigns, setAwardsCampaigns] = useState<AwardsCampaign[]>(
    () => pickBootArray(bootInit?.awardsCampaigns, cachedInit.awardsCampaigns, 'awardsCampaigns')
  );
  const [awardCategories, setAwardCategories] = useState<AwardCategory[]>(
    () => pickBootArray(bootInit?.awardCategories, cachedInit.awardCategories, 'awardCategories')
  );
  const [awardNominees, setAwardNominees] = useState<AwardNominee[]>(
    () => pickBootArray(bootInit?.awardNominees, cachedInit.awardNominees, 'awardNominees')
  );
  const [awardSettings, setAwardSettings] = useState<AwardSettings>(() => ({
    ...DEFAULT_AWARD_SETTINGS,
    ...(bootAwardSettings || {}),
  }));
  const [awardRegistrations, setAwardRegistrations] = useState<AwardRegistration[]>([]);
  const [awardVotes, setAwardVotes] = useState<AwardVote[]>([]);
  const [awardTransactions, setAwardTransactions] = useState<AwardTransaction[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminLog[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [adminsList, setAdminsList] = useState<AdminRecord[]>([]);
  const [supabaseRealtimeStatus, setSupabaseRealtimeStatus] =
    useState<SupabaseRealtimeStatus>('CONNECTING');
  const [supabaseAutoSyncStatus, setSupabaseAutoSyncStatus] = useState<{
    state: 'idle' | 'syncing' | 'synced' | 'error';
    lastSyncedAt: string | null;
    lastPushedCount: number;
    error: string | null;
  }>({
    state: 'idle',
    lastSyncedAt: null,
    lastPushedCount: 0,
    error: null,
  });
  const supabaseHydratedRef = useRef(false);
  const supabaseTableHashesRef = useRef<Map<SupabaseTableName, string>>(new Map());
  const lastRemoteSupabaseTsRef = useRef(0);
  const supabaseMirrorInFlightRef = useRef(false);
  const autoMediaMigrationDoneRef = useRef(false);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [recentTrackIds, setRecentTrackIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('zedvevo_recent_tracks');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [recentEpisodeIds, setRecentEpisodeIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('zedvevo_recent_episodes');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [youtubeDiscoverVideos, setYoutubeDiscoverVideos] = useState<YouTubeChannelVideo[]>(
    () => cachedInit.youtubeDiscoverVideos || []
  );
  const [loadingYouTubeDiscover, setLoadingYouTubeDiscover] = useState(
    !(cachedInit.youtubeDiscoverVideos && cachedInit.youtubeDiscoverVideos.length > 0)
  );
  const [loadingMoreYouTubeDiscover, setLoadingMoreYouTubeDiscover] = useState(false);
  const [youtubeDiscoverNextPageToken, setYoutubeDiscoverNextPageToken] = useState('');
  const [youtubeDiscoverHasMore, setYoutubeDiscoverHasMore] = useState(false);
  const [youtubeDiscoverQuery, setYoutubeDiscoverQuery] = useState('Zambian music video official');
  const [youtubeDiscoverError, setYoutubeDiscoverError] = useState('');
  const [selectedPlayVideo, setSelectedPlayVideo] = useState<
    { kind: 'zedvevo'; id: string } | { kind: 'youtube'; video: YouTubeChannelVideo } | null
  >(null);
  const [socialConnections, setSocialConnections] = useState<SocialConnection[]>([]);
  const [integrationsStatus, setIntegrationsStatus] = useState<IntegrationStatus | null>(null);

  const [followedArtistIds, setFollowedArtistIds] = useState<Set<string>>(new Set());
  const [legacyLikedTrackIds, setLegacyLikedTrackIds] = useState<Set<string>>(new Set());
  const [unifiedLikes, setUnifiedLikes] = useState<UnifiedLike[]>([]);

  // Audio player state
  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackPhase, setPlaybackPhase] = useState<'idle' | 'jingle' | 'song'>('idle');
  const [activeJingleTitle, setActiveJingleTitle] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [queue, setQueue] = useState<MusicTrack[]>([]);
  const [playerMode, setPlayerMode] = useState<'mini' | 'expanded' | 'hidden'>('hidden');
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<MusicTrack[]>([]);
  const currentTrackRef = useRef<MusicTrack | null>(null);
  const isPlayingRef = useRef(false);
  const playbackPhaseRef = useRef<'idle' | 'jingle' | 'song'>('idle');
  const pendingSongCandidatesRef = useRef<string[]>([]);
  const jinglePlayedSessionKeyRef = useRef<string>('');
  const jingleSettingsRef = useRef<JingleSettings>(DEFAULT_JINGLE_SETTINGS);
  const adminSettingsRef = useRef<AdminSettings>(adminSettings);
  const adminSettingsUpdatedAtMsRef = useRef<number>(0);
  const adminSettingsWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const shuffleRef = useRef(false);
  const repeatRef = useRef(false);
  const playbackRateRef = useRef(1);
  const playbackCandidatesRef = useRef<string[]>([]);
  const playbackCandidateIdxRef = useRef(0);
  const playbackAttemptIdRef = useRef(0);
  const vaultTriedKeyRef = useRef<string>('');
  const vaultObjectUrlRef = useRef<string | null>(null);
  const followPendingRef = useRef<Set<string>>(new Set());
  const likePendingRef = useRef<Set<string>>(new Set());
  const adImpressionRecordedSessionRef = useRef<Set<string>>(new Set());
  const handledDeepLinkRef = useRef(false);
  const fallbackAdsterraStateRef = useRef<FallbackAdsterraState | null>(null);
  const playedTrackCooldownRef = useRef<Record<string, number>>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem('zedvevo_play_cooldown') || '{}') as Record<string, number>;
      } catch {
        return {};
      }
    })()
  );

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    jingleSettingsRef.current = jingleSettings;
  }, [jingleSettings]);
  useEffect(() => {
    adminSettingsRef.current = adminSettings;
  }, [adminSettings]);
  useEffect(() => {
    shuffleRef.current = shuffle;
  }, [shuffle]);
  useEffect(() => {
    repeatRef.current = repeat;
  }, [repeat]);
  useEffect(() => {
    playbackRateRef.current = playbackRate;
  }, [playbackRate]);

  // Safety fallback so UI never stays stuck in loading state if completely offline
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoadingCatalog(false);
    }, 8_000);
    return () => window.clearTimeout(timer);
  }, []);

  // Persist lightweight catalog snapshot for instant 0.1s hydration on subsequent loads
  useEffect(() => {
    const saveTimer = window.setTimeout(() => {
      try {
        const snapshot: CachedCatalogSnapshot = {
          ts: Date.now(),
          adminSettings: {
            appName: adminSettings.appName,
            appDescription: adminSettings.appDescription,
            logoUrl: adminSettings.logoUrl,
            faviconUrl: adminSettings.faviconUrl,
            heroBannerUrl: adminSettings.heroBannerUrl,
            primaryColor: adminSettings.primaryColor,
            secondaryColor: adminSettings.secondaryColor,
            accentColor: adminSettings.accentColor,
            playerBrandName: adminSettings.playerBrandName,
            playerLogoUrl: adminSettings.playerLogoUrl,
            playerPrimaryColor: adminSettings.playerPrimaryColor,
            playerAccentColor: adminSettings.playerAccentColor,
            playerAutoplayDefault: adminSettings.playerAutoplayDefault,
            playerDefaultDownloadsEnabled: adminSettings.playerDefaultDownloadsEnabled,
            playerShowDownloadMenu: adminSettings.playerShowDownloadMenu,
            playerShowHomeSection: adminSettings.playerShowHomeSection,
            playerRecommendationCategories: adminSettings.playerRecommendationCategories,
            showHeroBanner: adminSettings.showHeroBanner,
            showMostViewedHome: adminSettings.showMostViewedHome,
            showSiteViewsCounter: adminSettings.showSiteViewsCounter,
            enableYouTubeDiscovery: adminSettings.enableYouTubeDiscovery,
            defaultDownloadsEnabled: adminSettings.defaultDownloadsEnabled,
            homepageSections: adminSettings.homepageSections,
            navLabels: adminSettings.navLabels,
            adsterraPublisherId: adminSettings.adsterraPublisherId,
            adsterraPopunderUrl: adminSettings.adsterraPopunderUrl,
            adsterraConfig: adminSettings.adsterraConfig,
            adNetworksConfig: adminSettings.adNetworksConfig,
            socialLinks: adminSettings.socialLinks,
          },
          profiles: profiles.slice(0, 60),
          artistProfiles: artistProfiles.slice(0, 60),
          tracks: rawPublicTracks.slice(0, 60),
          albums: rawPublicAlbums.slice(0, 40),
          playlists: rawPublicPlaylists.slice(0, 40),
          videos: rawPublicVideos.slice(0, 60),
          feedPosts: feedPosts.slice(0, 40),
          podcasts: rawPodcasts.slice(0, 30),
          podcastEpisodes: rawPodcastEpisodes.slice(0, 40),
          heroBanners: heroBanners.slice(0, 12),
          advertisements: advertisements.slice(0, 20),
          officialZedvevoVideos: officialZedvevoVideos.slice(0, 30),
          youtubeDiscoverVideos: youtubeDiscoverVideos.slice(0, 30),
          awardsCampaigns: awardsCampaigns.slice(0, 15),
          awardCategories: awardCategories.slice(0, 60),
          awardNominees: awardNominees.slice(0, 120),
        };
        localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(snapshot));
      } catch {
        // Ignore storage quota errors
      }
    }, 200);
    return () => window.clearTimeout(saveTimer);
  }, [
    adminSettings,
    profiles,
    artistProfiles,
    rawPublicTracks,
    rawPublicAlbums,
    rawPublicPlaylists,
    rawPublicVideos,
    feedPosts,
    rawPodcasts,
    rawPodcastEpisodes,
    heroBanners,
    advertisements,
    officialZedvevoVideos,
    youtubeDiscoverVideos,
    awardsCampaigns,
    awardCategories,
    awardNominees,
  ]);

  // Apply dynamic iOS Navy & White theme variables + video player colors, SEO metadata, page title & favicon
  useEffect(() => {
    const root = document.documentElement;
    if (adminSettings.primaryColor) root.style.setProperty('--brand-primary', adminSettings.primaryColor);
    if (adminSettings.secondaryColor) root.style.setProperty('--brand-secondary', adminSettings.secondaryColor);
    if (adminSettings.accentColor) root.style.setProperty('--brand-accent', adminSettings.accentColor);
    if (adminSettings.playerPrimaryColor) root.style.setProperty('--player-primary', adminSettings.playerPrimaryColor);
    if (adminSettings.playerAccentColor) root.style.setProperty('--player-accent', adminSettings.playerAccentColor);
    const appTitle =
      adminSettings.seoMetaTitle?.trim() ||
      (adminSettings.appName
        ? `${adminSettings.appName} — Music, Video, Podcasts & Creator Platform`
        : 'Zedvevo — Music, Video, Podcasts & Creator Platform');
    const appDescription =
      adminSettings.seoMetaDescription?.trim() ||
      adminSettings.appDescription?.trim() ||
      'Stream trending music, official music videos, podcasts, and creators on Zedvevo.';

    let resolvedTitle = appTitle;
    let resolvedDescription = appDescription;
    let resolvedOgType = 'website';
    let resolvedImage = `${window.location.origin}/assets/zedvevo-og.png`;
    let resolvedImageAlt = 'Zedvevo Official Media Platform';
    let resolvedUrl = window.location.href;

    const activeVideo =
      selectedPlayVideo?.kind === 'zedvevo'
        ? rawPublicVideos.find((v) => v.id === selectedPlayVideo.id)
        : selectedPlayVideo?.kind === 'youtube'
        ? selectedPlayVideo.video
        : null;

    if (activeVideo) {
      if ('sourceType' in activeVideo) {
        const art = resolveVideoArtwork(activeVideo);
        resolvedTitle = activeVideo.seoTitle || `${activeVideo.title} – ${activeVideo.artistName} | Zedvevo Videos`;
        resolvedDescription = activeVideo.seoDescription || activeVideo.description || `Watch ${activeVideo.title} on Zedvevo Videos.`;
        resolvedOgType = 'video.other';
        resolvedImage = art.og1200.startsWith('http') ? art.og1200 : `${window.location.origin}${art.og1200.startsWith('/') ? '' : '/'}${art.og1200}`;
        resolvedImageAlt = art.alt;
        resolvedUrl = `${window.location.origin}/video/${encodeURIComponent(activeVideo.slug || activeVideo.id)}`;
      } else {
        resolvedTitle = `${activeVideo.title} – ${activeVideo.channelTitle || 'Zedvevo Videos'} | Zedvevo Videos`;
        resolvedDescription = activeVideo.description || `Watch ${activeVideo.title} on Zedvevo Videos.`;
        resolvedOgType = 'video.other';
        resolvedImage = activeVideo.thumbnailUrl || resolvedImage;
        resolvedImageAlt = `${activeVideo.title} thumbnail`;
        resolvedUrl = `${window.location.origin}/video/${encodeURIComponent(activeVideo.youtubeId)}`;
      }
    } else if (currentTrack && currentTrack.mediaKind !== 'podcast_episode') {
      const art = resolveTrackArtwork(currentTrack);
      resolvedTitle = currentTrack.seoTitle || `${currentTrack.title} – ${currentTrack.artistName} | Zedvevo`;
      resolvedDescription =
        currentTrack.seoDescription ||
        currentTrack.description ||
        `Listen to "${currentTrack.title}" by ${currentTrack.artistName} on Zedvevo.`;
      resolvedOgType = 'music.song';
      resolvedImage = art.og1200.startsWith('http') ? art.og1200 : `${window.location.origin}${art.og1200.startsWith('/') ? '' : '/'}${art.og1200}`;
      resolvedImageAlt = art.alt;
      resolvedUrl = `${window.location.origin}/song/${encodeURIComponent(currentTrack.slug || currentTrack.id)}`;
    }

    document.title = resolvedTitle;

    const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
      if (!content) return;
      let meta = document.querySelector<HTMLMetaElement>(`meta[${attr}='${key}']`);
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute(attr, key);
        document.head.appendChild(meta);
      }
      meta.content = content;
    };

    upsertMeta('name', 'description', resolvedDescription);
    upsertMeta('property', 'og:title', resolvedTitle);
    upsertMeta('property', 'og:description', resolvedDescription);
    upsertMeta('property', 'og:type', resolvedOgType);
    upsertMeta('property', 'og:url', resolvedUrl);
    upsertMeta('property', 'og:image', resolvedImage);
    upsertMeta('property', 'og:image:alt', resolvedImageAlt);
    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', resolvedTitle);
    upsertMeta('name', 'twitter:description', resolvedDescription);
    upsertMeta('name', 'twitter:image', resolvedImage);
    upsertMeta('name', 'twitter:image:alt', resolvedImageAlt);

    let canonicalLink = document.querySelector<HTMLLinkElement>("link[rel='canonical']");
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = resolvedUrl;

    if (adminSettings.seoKeywords?.trim()) {
      upsertMeta('name', 'keywords', adminSettings.seoKeywords.trim());
    }
    const resolvedFavicon = (adminSettings.faviconUrl || '').trim();
    const inferIconType = (href: string): string => {
      const clean = href.split('?')[0].toLowerCase();
      if (clean.endsWith('.svg')) return 'image/svg+xml';
      if (clean.endsWith('.ico')) return 'image/x-icon';
      if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
      if (clean.endsWith('.webp')) return 'image/webp';
      if (clean.endsWith('.png')) return 'image/png';
      return '';
    };

    const existingIcons = document.querySelectorAll<HTMLLinkElement>("link[rel~='icon']");
    if (resolvedFavicon) {
      const customType = inferIconType(resolvedFavicon);
      existingIcons.forEach((el) => {
        el.href = resolvedFavicon;
        el.removeAttribute('sizes');
        if (customType) {
          el.type = customType;
        } else {
          el.removeAttribute('type');
        }
      });
      if (existingIcons.length === 0) {
        const iconLink = document.createElement('link');
        iconLink.rel = 'icon';
        if (customType) iconLink.type = customType;
        iconLink.href = resolvedFavicon;
        document.head.appendChild(iconLink);
      }
      let appleLink = document.querySelector<HTMLLinkElement>("link[rel='apple-touch-icon']");
      if (!appleLink) {
        appleLink = document.createElement('link');
        appleLink.rel = 'apple-touch-icon';
        document.head.appendChild(appleLink);
      }
      appleLink.href = resolvedFavicon;
    } else {
      // Restore accurate default favicon & touch icons without overwriting sizes/types
      const ensureIcon = (selector: string, attrs: Record<string, string>) => {
        let link = document.querySelector<HTMLLinkElement>(selector);
        if (!link) {
          link = document.createElement('link');
          document.head.appendChild(link);
        }
        Object.entries(attrs).forEach(([k, v]) => link!.setAttribute(k, v));
      };
      ensureIcon("link[rel='icon'][sizes='any']", {
        rel: 'icon',
        type: 'image/x-icon',
        sizes: 'any',
        href: '/favicon.ico',
      });
      ensureIcon("link[rel='shortcut icon']", {
        rel: 'shortcut icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      });
      ensureIcon("link[rel='icon'][sizes='32x32']", {
        rel: 'icon',
        type: 'image/png',
        sizes: '32x32',
        href: '/assets/favicon-32x32.png',
      });
      ensureIcon("link[rel='icon'][sizes='192x192']", {
        rel: 'icon',
        type: 'image/png',
        sizes: '192x192',
        href: '/assets/zedvevo-icon-192.png',
      });
      ensureIcon("link[rel='apple-touch-icon'][sizes='180x180']", {
        rel: 'apple-touch-icon',
        sizes: '180x180',
        href: '/assets/apple-touch-icon.png',
      });
    }
  }, [adminSettings, currentTrack, selectedPlayVideo, rawPublicVideos]);

  const refreshOfficialYouTubeStatus = async (): Promise<OfficialYouTubeStatus> => {
    const status = await fetchOfficialYouTubeStatus();
    setOfficialYouTubeStatus(status);
    return status;
  };

  const fetchOfficialChannelVideos = async (refresh = false): Promise<YouTubeChannelVideo[]> => {
    setLoadingOfficialVideos(true);
    try {
      const res = await fetchOfficialZedvevoVideos(refresh);
      const vids = Array.isArray(res.videos) ? (res.videos as YouTubeChannelVideo[]) : [];
      setOfficialZedvevoVideos(vids);
      return vids;
    } catch {
      return [];
    } finally {
      setLoadingOfficialVideos(false);
    }
  };

  const searchYouTubeDiscover = async (
    queryText = 'Zambian music video official',
    refresh = false,
    options?: { random?: boolean; append?: boolean; pageToken?: string }
  ): Promise<YouTubeChannelVideo[]> => {
    const cleanQ = queryText.trim() || 'Zambian music video official';
    const isAppend = Boolean(options?.append && options?.pageToken);
    if (!isAppend) {
      setYoutubeDiscoverQuery(cleanQ);
      setLoadingYouTubeDiscover(true);
    } else {
      setLoadingMoreYouTubeDiscover(true);
    }
    setYoutubeDiscoverError('');
    try {
      const recentWatchedIds = watchHistory
        .map((w) => w.youtubeId)
        .filter((id): id is string => Boolean(id));
      const recentRecIds = readRecentYtRecs();
      const excludeIds =
        !isAppend && options?.random
          ? Array.from(new Set([...recentWatchedIds, ...recentRecIds])).slice(0, 30)
          : [];
      const params = new URLSearchParams({ q: cleanQ });
      if (refresh && !isAppend) params.set('refresh', 'true');
      if (options?.random && !isAppend) params.set('random', 'true');
      if (excludeIds.length > 0) params.set('exclude', excludeIds.join(','));
      if (isAppend && options?.pageToken) params.set('pageToken', options.pageToken);

      const res = await fetch(`/api/youtube/discover?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load videos right now.');
      }
      const list = Array.isArray(data.videos) ? (data.videos as YouTubeChannelVideo[]) : [];
      const nextToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : '';
      const hasMore = Boolean(data.hasMore && nextToken);
      setYoutubeDiscoverNextPageToken(nextToken);
      setYoutubeDiscoverHasMore(hasMore);

      setYoutubeDiscoverVideos((prev) => {
        const merged = new Map<string, YouTubeChannelVideo>();
        if (isAppend) {
          prev.forEach((v) => {
            if (v?.youtubeId) merged.set(v.youtubeId, v);
          });
          list.forEach((v) => {
            if (v?.youtubeId && !merged.has(v.youtubeId)) merged.set(v.youtubeId, v);
          });
        } else {
          list.forEach((v) => {
            if (v?.youtubeId) merged.set(v.youtubeId, v);
          });
          prev.forEach((v) => {
            if (v?.youtubeId && !merged.has(v.youtubeId)) merged.set(v.youtubeId, v);
          });
        }
        return Array.from(merged.values());
      });
      if (!isAppend) {
        const nextRecent = Array.from(
          new Set([...list.slice(0, 12).map((v) => v.youtubeId), ...recentRecIds])
        ).slice(0, 45);
        saveRecentYtRecs(nextRecent);
      }
      return list;
    } catch (err) {
      setYoutubeDiscoverError(err instanceof Error ? err.message : 'Unable to load videos.');
      return [];
    } finally {
      if (!isAppend) {
        setLoadingYouTubeDiscover(false);
      } else {
        setLoadingMoreYouTubeDiscover(false);
      }
    }
  };

  const loadMoreYouTubeDiscover = async (): Promise<YouTubeChannelVideo[]> => {
    if (loadingMoreYouTubeDiscover || loadingYouTubeDiscover) return [];
    if (!youtubeDiscoverNextPageToken || !youtubeDiscoverHasMore) return [];
    return searchYouTubeDiscover(youtubeDiscoverQuery, false, {
      append: true,
      pageToken: youtubeDiscoverNextPageToken,
    });
  };

  const openAuthModal = (mode: 'login' | 'register' | 'recovery' | 'google_onboarding' = 'login') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  const clearAuthModalError = () => {
    setAuthModalError('');
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
  };

  const recordActivityLog = async (params: {
    actionType: ActivityActionType;
    affectedRecordId: string;
    targetType?: string;
    previousValues?: unknown;
    newValues?: unknown;
    details?: string;
    userId?: string;
  }): Promise<void> => {
    const activeUser = auth.currentUser;
    if (!activeUser || !params.affectedRecordId) return;
    try {
      const token = await activeUser.getIdToken();
      if (!token) return;
      const res = await fetch('/api/activity/log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          actionType: params.actionType,
          affectedRecordId: params.affectedRecordId,
          targetType: params.targetType,
          previousValues: params.previousValues,
          newValues: params.newValues,
          details: params.details,
          ...(params.userId ? { userId: params.userId } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; id?: string } | null;
      if (res.ok && json?.id) {
        const entry: ActivityLog = {
          id: json.id,
          userId: params.userId || activeUser.uid,
          actionType: params.actionType,
          affectedRecordId: params.affectedRecordId,
          targetType: params.targetType,
          previousValues:
            params.previousValues !== undefined
              ? typeof params.previousValues === 'string'
                ? params.previousValues
                : JSON.stringify(params.previousValues)
              : undefined,
          newValues:
            params.newValues !== undefined
              ? typeof params.newValues === 'string'
                ? params.newValues
                : JSON.stringify(params.newValues)
              : undefined,
          details: params.details,
          timestamp: new Date().toISOString(),
        };
        setActivityLogs((prev) => [entry, ...prev.filter((a) => a.id !== entry.id)].slice(0, 400));
      }
    } catch {
      // Non-blocking audit log fallback
    }
  };

  const bootstrapVerifiedUserDocs = async (
    user: User,
    explicitDraft?: PendingRegistrationDraft | null
  ): Promise<boolean> => {
    let draft: PendingRegistrationDraft | null = explicitDraft || null;
    if (!draft) {
      try {
        const raw = localStorage.getItem('zedvevo_pending_reg');
        if (raw) {
          const parsed = JSON.parse(raw) as PendingRegistrationDraft;
          if (parsed && parsed.uid === user.uid) {
            draft = parsed;
          }
        }
      } catch {
        draft = null;
      }
    }

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const sb = getSupabaseClient();
      const normalizedEmail = (user.email || '').trim().toLowerCase();
      let existingPubData: Partial<PublicProfile> | undefined = profiles.find((p) => p.uid === user.uid);
      let existingArtData: Partial<ArtistProfile> | undefined = artistProfiles.find((a) => a.uid === user.uid);
      let pubLookupSucceeded = false;
      let pubLookupError = '';

      if (sb) {
        try {
          const [pubRes, artRes] = await Promise.all([
            sb.from('public_profiles').select('payload').eq('id', user.uid).maybeSingle(),
            sb.from('artist_profiles').select('payload').eq('id', user.uid).maybeSingle(),
          ]);
          if (!pubRes.error) {
            pubLookupSucceeded = true;
            if (pubRes.data?.payload && typeof pubRes.data.payload === 'object') {
              existingPubData = pubRes.data.payload as Partial<PublicProfile>;
            }
          } else {
            pubLookupError = pubRes.error.message || 'Database permission error while loading profile.';
          }
          if (!artRes.error && artRes.data?.payload && typeof artRes.data.payload === 'object') {
            existingArtData = artRes.data.payload as Partial<ArtistProfile>;
          }
        } catch (lookupErr) {
          pubLookupError = lookupErr instanceof Error ? lookupErr.message : 'Unable to reach profile database.';
        }
      }

      const oauthDraft = !draft ? readPendingOAuthDraft() : null;
      const isGoogleUser = user.providerData.some((p) => p.providerId === 'google');

      const VALID_ROLES: AccountRole[] = ['listener', 'artist', 'creator', 'label', 'influencer'];
      const isEmailSuperAdmin = Boolean(normalizedEmail && SUPER_ADMIN_EMAILS.has(normalizedEmail));
      const existingRoleRaw = String(existingPubData?.role || '').trim().toLowerCase();
      const oauthDraftRole =
        oauthDraft?.role && VALID_ROLES.includes(oauthDraft.role) ? oauthDraft.role : null;
      const resolvedRole: AccountRole =
        draft?.role && VALID_ROLES.includes(draft.role)
          ? draft.role
          : !existingPubData && oauthDraftRole
            ? oauthDraftRole
            : existingPubData?.role && VALID_ROLES.includes(existingPubData.role as AccountRole)
              ? (existingPubData.role as AccountRole)
              : oauthDraftRole && !existingPubData?.onboardingCompleted
                ? oauthDraftRole
                : 'listener';

      const rawDisplayName =
        draft?.artistName ||
        draft?.fullName ||
        (!existingPubData ? oauthDraft?.artistName || oauthDraft?.fullName : '') ||
        existingPubData?.displayName ||
        user.displayName ||
        normalizedEmail.split('@')[0] ||
        'Zedvevo Member';
      const displayName = rawDisplayName.trim().slice(0, 120) || 'Zedvevo Member';

      const safeGenre = (draft?.genre ?? existingPubData?.genre ?? oauthDraft?.genre ?? '').trim().slice(0, 80);
      const safeCountry = (draft?.country ?? existingPubData?.country ?? oauthDraft?.country ?? '').trim().slice(0, 80);
      const safeCity = (draft?.city ?? existingPubData?.city ?? oauthDraft?.city ?? '').trim().slice(0, 80);
      const safeBio = (draft?.bio ?? existingPubData?.bio ?? oauthDraft?.bio ?? '').trim().slice(0, 1000);
      const safeAvatarUrl = (draft?.avatarUrl ?? existingPubData?.avatarUrl ?? user.photoURL ?? '').trim().slice(0, 2048);

      const locationStr =
        safeCity || safeCountry
          ? [safeCity, safeCountry].filter(Boolean).join(', ').slice(0, 120)
          : existingPubData?.location;

      const existingExt = existingPubData as (Partial<PublicProfile> & { isSubscribed?: boolean; subscriptionExpiry?: string; suspended?: boolean }) | undefined;
      const nextPrivateUser: UserPrivate = {
        uid: user.uid,
        email: normalizedEmail || existingPubData?.contactEmail || '',
        displayName,
        role: resolvedRole,
        isSubscribed: Boolean(existingExt?.isSubscribed ?? false),
        subscriptionExpiry: existingExt?.subscriptionExpiry,
        suspended: Boolean(existingExt?.suspended ?? false),
      };

      const nowIso = new Date().toISOString();
      const hasCompletedOnboarding = Boolean(
        existingPubData?.onboardingCompleted ||
        draft ||
        oauthDraft ||
        isEmailSuperAdmin ||
        existingRoleRaw === 'admin'
      );
      const nextPublicProfile: PublicProfile = {
        ...(existingPubData || {}),
        uid: user.uid,
        displayName,
        role: existingRoleRaw === 'admin' ? ('admin' as AccountRole) : resolvedRole,
        avatarUrl: safeAvatarUrl || undefined,
        bio: safeBio || undefined,
        genre: safeGenre || undefined,
        country: safeCountry || undefined,
        city: safeCity || undefined,
        location: locationStr,
        contactEmail: existingPubData?.contactEmail || nextPrivateUser.email || undefined,
        verified: Boolean(existingPubData?.verified ?? false),
        featured: Boolean(existingPubData?.featured ?? false),
        followersCount: Number(existingPubData?.followersCount ?? 0),
        followingCount: Number(existingPubData?.followingCount ?? 0),
        ...(hasCompletedOnboarding ? { onboardingCompleted: true } : {}),
      };

      const isNewAccount = !existingPubData && pubLookupSucceeded;
      const missingGoogleFields = Boolean(
        existingPubData &&
          ((!existingPubData.avatarUrl && user.photoURL) ||
            (!existingPubData.contactEmail && normalizedEmail))
      );
      const shouldSyncProfile =
        !existingPubData ||
        missingGoogleFields ||
        Boolean(draft && (existingPubData.role !== draft.role || existingPubData.displayName !== displayName)) ||
        Boolean(oauthDraft && !existingPubData.onboardingCompleted && existingPubData.role !== resolvedRole);

      const profileRecordToPersist: Record<string, unknown> = {
        ...(nextPublicProfile as unknown as Record<string, unknown>),
        id: user.uid,
        uid: user.uid,
        createdAt: existingPubData?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      let artistPayload: ArtistProfile | null = null;
      if (resolvedRole !== 'listener' && !existingArtData) {
        artistPayload = {
          uid: user.uid,
          artistName: (draft?.artistName || (!existingPubData ? oauthDraft?.artistName : '') || displayName).trim().slice(0, 120) || displayName,
          genre: safeGenre || 'Music',
          country: safeCountry || 'Zambia',
          city: safeCity || 'Lusaka',
          bio: safeBio,
          avatarUrl: safeAvatarUrl,
          verified: Boolean(nextPublicProfile.verified),
          followersCount: nextPublicProfile.followersCount,
          followingCount: nextPublicProfile.followingCount,
        };
        setArtistProfiles((prev) =>
          prev.some((a) => a.uid === user.uid) ? prev : [artistPayload!, ...prev]
        );
      }

      let pubSyncOk = false;
      let pubSyncError = '';
      if (shouldSyncProfile) {
        const pubSyncRes = await syncOwnItemToSupabase('public_profiles', profileRecordToPersist).catch(
          (err: unknown) => ({
            ok: false,
            error: err instanceof Error ? err.message : 'Unable to save profile to database.',
          })
        );
        if (pubSyncRes.ok) {
          pubSyncOk = true;
        } else {
          pubSyncError = pubSyncRes.error || pubLookupError || 'Database rejected profile save.';
        }
        if (artistPayload) {
          await syncOwnItemToSupabase('artist_profiles', {
            ...(artistPayload as unknown as Record<string, unknown>),
            id: user.uid,
            uid: user.uid,
            createdAt: nowIso,
            updatedAt: nowIso,
          }).catch(() => {});
        }
        if (isNewAccount && pubSyncRes.ok) {
          void recordActivityLog({
            actionType: 'user_registered',
            affectedRecordId: user.uid,
            targetType: 'user',
            newValues: {
              email: nextPrivateUser.email,
              displayName,
              role: resolvedRole,
              provider: isGoogleUser ? 'google' : 'email',
            },
            details: `Registered new ${resolvedRole} account via ${isGoogleUser ? 'Google' : 'Email'} (${nextPrivateUser.email || user.uid})`,
          });
        }
      } else if (artistPayload) {
        await syncOwnItemToSupabase('artist_profiles', {
          ...(artistPayload as unknown as Record<string, unknown>),
          id: user.uid,
          uid: user.uid,
          createdAt: nowIso,
          updatedAt: nowIso,
        }).catch(() => {});
      }

      setCurrentPrivateUser(nextPrivateUser);
      setCurrentProfile((prev) => ({
        ...(prev && prev.uid === user.uid ? prev : {}),
        ...nextPublicProfile,
        role: nextPublicProfile.role,
      }));
      setProfiles((prev) =>
        prev.some((p) => p.uid === user.uid)
          ? prev.map((p) => (p.uid === user.uid ? { ...p, ...nextPublicProfile } : p))
          : [nextPublicProfile, ...prev]
      );

      if (draft) {
        try {
          localStorage.removeItem('zedvevo_pending_reg');
        } catch {
          // Ignore storage error
        }
      }
      if (oauthDraft) {
        try {
          localStorage.removeItem(PENDING_OAUTH_REG_KEY);
        } catch {
          // Ignore storage error
        }
      }

      const adminFlag =
        isEmailSuperAdmin ||
        existingRoleRaw === 'admin' ||
        Boolean((existingPubData as { isAdmin?: boolean } | undefined)?.isAdmin);
      setIsAdmin(adminFlag);
      setFirebaseAdminDiagnosticMode(adminFlag);
      writeAuthProfileCache(user.uid, nextPublicProfile, adminFlag);

      const pendingOAuthRedirect = consumePendingOAuthRedirect();
      const shouldPromptGoogleOnboarding = isNewAccount && isGoogleUser && !draft && !oauthDraft && !adminFlag;

      // Prompt brand-new Google users who clicked "Sign In" (no Create Account draft) to pick Listener vs Artist
      if (shouldPromptGoogleOnboarding) {
        setAuthModalMode('google_onboarding');
        setIsAuthModalOpen(true);
      } else if (pendingOAuthRedirect && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('zedvevo:auth-redirect', {
            detail: { role: nextPublicProfile.role, isAdmin: adminFlag },
          })
        );
      }

      // Ensure every registered user always follows all admin accounts (and admins backfill existing users once per session)
      // Also passes profile/artistProfile for new accounts so the server writer guarantees DB persistence even if RLS blocks direct write.
      const syncKey = `${user.uid}:${adminFlag ? 'admin' : 'user'}`;
      if (!autoFollowSyncedRef.current.has(syncKey)) {
        autoFollowSyncedRef.current.add(syncKey);
        void autoFollowAdminsInSupabase({
          ...(shouldSyncProfile ? { profile: profileRecordToPersist } : {}),
          ...(artistPayload
            ? {
                artistProfile: {
                  ...(artistPayload as unknown as Record<string, unknown>),
                  id: user.uid,
                  uid: user.uid,
                },
              }
            : {}),
          ...(adminFlag ? { backfillAll: true } : {}),
        })
          .then((autoRes) => {
            if (autoRes.ok && Array.isArray(autoRes.followingIds) && autoRes.followingIds.length > 0) {
              const syncedSet = new Set<string>(autoRes.followingIds);
              setFollowedArtistIds(syncedSet);
              writeFollowedIdsLocal(user.uid, syncedSet);
              setCurrentProfile((prev) =>
                prev && prev.uid === user.uid
                  ? {
                      ...prev,
                      followingIds: autoRes.followingIds,
                      followingCount: Math.max(
                        autoRes.followingIds!.length,
                        autoRes.followingCount ?? prev.followingCount ?? 0
                      ),
                    }
                  : prev
              );
            } else if (!autoRes.ok) {
              autoFollowSyncedRef.current.delete(syncKey);
              // Only report a DB error if BOTH the direct profile write AND server fallback failed.
              // Keep signed-in Google users on the onboarding step (never kick them back to Sign In).
              if (shouldSyncProfile && !existingPubData && !pubSyncOk && (pubSyncError || autoRes.error || pubLookupError)) {
                const dbErrMsg =
                  pubSyncError ||
                  autoRes.error ||
                  pubLookupError ||
                  'Signed in with Google, but your profile could not be saved to the database yet.';
                setAuthModalError(dbErrMsg);
                if (isGoogleUser && !adminFlag) {
                  setAuthModalMode('google_onboarding');
                  setIsAuthModalOpen(true);
                }
              }
            }
          })
          .catch((autoErr: unknown) => {
            autoFollowSyncedRef.current.delete(syncKey);
            if (shouldSyncProfile && !existingPubData && !pubSyncOk && (pubSyncError || pubLookupError)) {
              const errMsg =
                pubSyncError ||
                (autoErr instanceof Error ? autoErr.message : '') ||
                pubLookupError ||
                'Signed in with Google, but your profile could not be saved to the database yet.';
              setAuthModalError(errMsg);
              if (isGoogleUser && !adminFlag) {
                setAuthModalMode('google_onboarding');
                setIsAuthModalOpen(true);
              }
            }
          });
      }
      return adminFlag;
    }

    const userDocRef = doc(db, 'users', user.uid);
    const pubDocRef = doc(db, 'publicProfiles', user.uid);
    const [userSnap, pubSnap] = await Promise.all([
      getDoc(userDocRef).catch(() => null),
      getDoc(pubDocRef).catch(() => null),
    ]);

    const normalizedEmail = (user.email || '').trim().toLowerCase();
    const existingUserData = userSnap?.exists() ? (userSnap.data() as Partial<UserPrivate>) : undefined;
    const existingPubData = pubSnap?.exists() ? (pubSnap.data() as Partial<PublicProfile>) : undefined;

    const rawDisplayName =
      draft?.artistName ||
      draft?.fullName ||
      existingPubData?.displayName ||
      existingUserData?.displayName ||
      user.displayName ||
      normalizedEmail.split('@')[0] ||
      'Zedvevo Member';
    const displayName = rawDisplayName.trim().slice(0, 120) || 'Zedvevo Member';

    const VALID_ROLES: AccountRole[] = ['listener', 'artist', 'creator', 'label', 'influencer'];
    const resolvedRole: AccountRole =
      draft?.role && VALID_ROLES.includes(draft.role)
        ? draft.role
        : existingUserData?.role && VALID_ROLES.includes(existingUserData.role)
          ? existingUserData.role
          : existingPubData?.role && VALID_ROLES.includes(existingPubData.role)
            ? existingPubData.role
            : 'listener';

    const safeGenre = (draft?.genre ?? existingPubData?.genre ?? '').trim().slice(0, 80);
    const safeCountry = (draft?.country ?? existingPubData?.country ?? '').trim().slice(0, 80);
    const safeCity = (draft?.city ?? existingPubData?.city ?? '').trim().slice(0, 80);
    const safeBio = (draft?.bio ?? existingPubData?.bio ?? '').trim().slice(0, 1000);
    const safeAvatarUrl = (draft?.avatarUrl ?? existingPubData?.avatarUrl ?? user.photoURL ?? '').trim().slice(0, 2048);

    const nextPrivateUser: UserPrivate = {
      uid: user.uid,
      email: normalizedEmail || existingUserData?.email || '',
      displayName,
      role: resolvedRole,
      isSubscribed: Boolean(existingUserData?.isSubscribed ?? false),
      subscriptionExpiry: existingUserData?.subscriptionExpiry,
      suspended: Boolean(existingUserData?.suspended ?? false),
    };

    if (!userSnap?.exists()) {
      await setDoc(userDocRef, {
        uid: user.uid,
        email: nextPrivateUser.email,
        displayName,
        role: resolvedRole,
        isSubscribed: false,
        suspended: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    } else {
      const isLegacyShape =
        typeof existingUserData?.isSubscribed !== 'boolean' ||
        typeof existingUserData?.suspended !== 'boolean' ||
        !existingUserData?.displayName ||
        !existingUserData?.role ||
        !VALID_ROLES.includes(existingUserData.role);
      if (isLegacyShape) {
        await setDoc(userDocRef, {
          uid: user.uid,
          email: nextPrivateUser.email,
          displayName,
          role: resolvedRole,
          isSubscribed: Boolean(existingUserData?.isSubscribed ?? false),
          suspended: Boolean(existingUserData?.suspended ?? false),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      } else if (draft && existingUserData?.role !== draft.role) {
        await updateDoc(userDocRef, {
          displayName,
          role: draft.role,
          email: nextPrivateUser.email,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      } else if (normalizedEmail && existingUserData?.email !== normalizedEmail) {
        await updateDoc(userDocRef, {
          email: normalizedEmail,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }

    const locationStr =
      safeCity || safeCountry
        ? [safeCity, safeCountry].filter(Boolean).join(', ').slice(0, 120)
        : existingPubData?.location;

    const nextPublicProfile: PublicProfile = {
      ...(existingPubData || {}),
      uid: user.uid,
      displayName,
      role: resolvedRole,
      avatarUrl: safeAvatarUrl || undefined,
      bio: safeBio || undefined,
      genre: safeGenre || undefined,
      country: safeCountry || undefined,
      city: safeCity || undefined,
      location: locationStr,
      contactEmail: existingPubData?.contactEmail || nextPrivateUser.email || undefined,
      verified: Boolean(existingPubData?.verified ?? false),
      featured: Boolean(existingPubData?.featured ?? false),
      followersCount: Number(existingPubData?.followersCount ?? 0),
      followingCount: Number(existingPubData?.followingCount ?? 0),
    };

    if (!pubSnap?.exists()) {
      await setDoc(
        pubDocRef,
        cleanObject({
          ...nextPublicProfile,
          verified: false,
          followersCount: 0,
          followingCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      ).catch(() => {});
    } else if (draft && (existingPubData?.role !== draft.role || existingPubData?.displayName !== displayName)) {
      await updateDoc(
        pubDocRef,
        cleanObject({
          displayName,
          role: draft.role,
          avatarUrl: safeAvatarUrl || undefined,
          bio: safeBio || undefined,
          genre: safeGenre || undefined,
          country: safeCountry || undefined,
          city: safeCity || undefined,
          location: locationStr,
          updatedAt: serverTimestamp(),
        })
      ).catch(() => {});
    }

    if (resolvedRole !== 'listener') {
      const artistDocRef = doc(db, 'artist_profiles', user.uid);
      const artistSnap = await getDoc(artistDocRef).catch(() => null);
      if (!artistSnap?.exists()) {
        const artistPayload: ArtistProfile = {
          uid: user.uid,
          artistName: (draft?.artistName || displayName).trim().slice(0, 120) || displayName,
          genre: safeGenre || 'Music',
          country: safeCountry || 'Zambia',
          city: safeCity || 'Lusaka',
          bio: safeBio,
          avatarUrl: safeAvatarUrl,
          verified: Boolean(nextPublicProfile.verified),
          followersCount: nextPublicProfile.followersCount,
          followingCount: nextPublicProfile.followingCount,
        };
        await setDoc(
          artistDocRef,
          cleanObject({
            ...artistPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        ).catch(() => {});
        setArtistProfiles((prev) =>
          prev.some((a) => a.uid === user.uid) ? prev : [artistPayload, ...prev]
        );
      }
    }

    // Hydrate React state & local profiles immediately with the database-confirmed role and profile
    setCurrentPrivateUser(nextPrivateUser);
    setCurrentProfile((prev) => ({
      ...(prev && prev.uid === user.uid ? prev : {}),
      ...nextPublicProfile,
      // Prefer stored remote/persisted role when DB doc exists
      role: resolvedRole,
    }));
    setProfiles((prev) =>
      prev.some((p) => p.uid === user.uid)
        ? prev.map((p) => (p.uid === user.uid ? { ...p, ...nextPublicProfile } : p))
        : [nextPublicProfile, ...prev]
    );

    if (draft) {
      try {
        localStorage.removeItem('zedvevo_pending_reg');
      } catch {
        // Ignore storage error
      }
    }

    let adminFlag = Boolean(
      user.email && SUPER_ADMIN_EMAILS.has(user.email.trim().toLowerCase())
    );
    if (!adminFlag) {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid)).catch(() => null);
      adminFlag = Boolean(adminSnap?.exists());
    }
    if (adminFlag) {
      await setDoc(
        doc(db, 'admins', user.uid),
        {
          uid: user.uid,
          email: user.email || '',
          role: 'super_admin',
          createdAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }
    setIsAdmin(adminFlag);
    setFirebaseAdminDiagnosticMode(adminFlag);
    return adminFlag;
  };

  const refreshIntegrationsStatus = async (): Promise<void> => {
    try {
      const headers: Record<string, string> = {};
      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => '');
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/integrations/status', { headers });
      if (res.ok) {
        const data = await res.json();
        setIntegrationsStatus(data);
      }
    } catch {
      // Ignore transient fetch errors
    }
  };

  const lastYoutubeSyncVersionRef = useRef<number | undefined>(undefined);
  const signupInProgressRef = useRef<boolean>(false);
  const autoFollowSyncedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    void refreshIntegrationsStatus();
    refreshOfficialYouTubeStatus().catch(() => {});
  }, [firebaseUser?.uid, isAdmin]);

  useEffect(() => {
    fetchOfficialChannelVideos().catch(() => {});
    void searchYouTubeDiscover('Zambian music video official', false, { random: true });
  }, []);

  useEffect(() => {
    const nextVersion = adminSettings.youtubeSyncVersion;
    if (typeof nextVersion !== 'number' || nextVersion <= 0) return;
    if (lastYoutubeSyncVersionRef.current === undefined) {
      lastYoutubeSyncVersionRef.current = nextVersion;
      return;
    }
    if (lastYoutubeSyncVersionRef.current === nextVersion) return;
    lastYoutubeSyncVersionRef.current = nextVersion;

    void refreshIntegrationsStatus();
    refreshOfficialYouTubeStatus().catch(() => {});
    fetchOfficialChannelVideos(true).catch(() => {});
    void searchYouTubeDiscover(youtubeDiscoverQuery || 'Zambian music video official', true, { random: true });
  }, [adminSettings.youtubeSyncVersion]);

  // Open password reset modal automatically when returning from a Supabase recovery email link
  // and surface any OAuth redirect error inside AuthModal cleanly
  useEffect(() => {
    const oauthErr = consumeOAuthErrorFromUrl();
    if (oauthErr) {
      setAuthVerifying(false);
      setAuthModalError(oauthErr);
      setAuthModalMode('login');
      setIsAuthModalOpen(true);
    }
    const unsubscribeAuthError = onAuthError((message) => {
      setAuthVerifying(false);
      setAuthModalError(message);
      setAuthModalMode('login');
      setIsAuthModalOpen(true);
    });
    const unsubscribeRecovery = onPasswordRecovery(() => {
      setAuthVerifying(false);
      setAuthModalMode('recovery');
      setIsAuthModalOpen(true);
    });
    return () => {
      unsubscribeAuthError();
      unsubscribeRecovery();
    };
  }, []);

  // Auth listener & immediate session login + background doc bootstrap
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        // Never wipe a valid stored Supabase session on a transient null emission or race condition
        if (hasStoredSupabaseSession()) {
          setAuthReady(true);
          setAuthVerifying(false);
          return;
        }
        setFirebaseUser(null);
        clearAuthProfileCache();
        setFirebaseAdminDiagnosticMode(false);
        setCurrentProfile(null);
        setCurrentPrivateUser(null);
        setIsAdmin(false);
        setFollowedArtistIds(new Set());
        setLegacyLikedTrackIds(new Set());
        setUnifiedLikes([]);
        setNotifications([]);
        setPayments([]);
        setUploadRecords([]);
        setUploadPayments([]);
        setUploadProcessingJobs([]);
        setWithdrawals([]);
        setMyTracks([]);
        setMyAlbums([]);
        setMyPlaylists([]);
        setMyVideos([]);
        setAllUsers([]);
        setAllTracksAdmin([]);
        setAudioProcessingJobs([]);
        setDownloadRecords([]);
        setStreamingHistory([]);
        setWatchHistory(readGuestWatchHistoryLocal());
        setLikedVideoBookmarks([]);
        setDislikedVideoBookmarks([]);
        setSavedVideoBookmarks([]);
        setUserVideoPreferences(readVideoPrefsLocal());
        setSavedPostIds(new Set());
        setReports([]);
        setYoutubeUploadJobs([]);
        setYoutubeUploadHistory([]);
        setAdAnalyticsEvents([]);
        setAdminLogs([]);
        setActivityLogs([]);
        setSocialConnections([]);
        setAwardRegistrations([]);
        setAwardVotes([]);
        setAwardTransactions([]);
        setAuthReady(true);
        setAuthVerifying(false);
        return;
      }
      setFirebaseUser(user);

      const cachedAuth = readAuthProfileCache(user.uid);
      const emailAdmin = Boolean(
        user.email && SUPER_ADMIN_EMAILS.has(user.email.trim().toLowerCase())
      );
      const resolvedAdminImmediate = emailAdmin || Boolean(cachedAuth?.isAdmin);
      setIsAdmin(resolvedAdminImmediate);
      setFirebaseAdminDiagnosticMode(resolvedAdminImmediate);

      setCurrentProfile((prev) => {
        if (prev && prev.uid === user.uid) return prev;
        return cachedAuth?.profile || buildImmediateFallbackProfile(user, cachedInit.profiles || []);
      });

      // Mark auth ready immediately so login happens without waiting on Firestore bootstrap roundtrips
      setAuthReady(true);

      // Avoid racing with signUpWithEmail which writes the pending registration draft explicitly
      if (signupInProgressRef.current) {
        return;
      }

      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const localFollowing = readFollowedIdsLocal(user.uid);
        const profileFollowing = Array.isArray(cachedAuth?.profile?.followingIds)
          ? cachedAuth!.profile!.followingIds!
          : [];
        const merged = new Set<string>([...localFollowing, ...profileFollowing]);
        if (merged.size > 0) {
          setFollowedArtistIds(merged);
        }
        const savedLikes = readLocalLikes(user.uid);
        if (savedLikes.length > 0) {
          setUnifiedLikes(savedLikes);
        }
        const savedHistory = readLocalStreamingHistory(user.uid);
        const guestHistory = readLocalStreamingHistory('guest');
        const combinedHist = [...savedHistory, ...guestHistory].filter(
          (item, idx, arr) => item?.id && arr.findIndex((x) => x.trackId === item.trackId) === idx
        );
        if (combinedHist.length > 0) {
          setStreamingHistory(combinedHist.slice(0, 100));
        }
      }

      void bootstrapVerifiedUserDocs(user)
        .catch((error) => {
          if (!FIRESTORE_CATALOG_DISCONNECTED) {
            reportFirestoreListenerError(error, OperationType.WRITE, `users/${user.uid}`);
          } else {
            const msg = error instanceof Error ? error.message : 'Unable to load your Zedvevo profile.';
            setAuthModalError(msg);
          }
        })
        .finally(() => {
          setAuthVerifying(false);
        });
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (firebaseUser?.uid) {
      writeAuthProfileCache(firebaseUser.uid, currentProfile, isAdmin);
    }
  }, [firebaseUser?.uid, currentProfile, isAdmin]);

  useEffect(() => {
    setFirebaseAdminDiagnosticMode(isAdmin);
  }, [isAdmin]);

  // Public Catalog Live Listeners (disconnected when Supabase is primary to avoid Firebase 429 quota exhaustion)
  useEffect(() => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      void fetchJinglesConfigApi().then((cfg) => {
        if (cfg) {
          setJingleSettings((prev) => ({
            ...DEFAULT_JINGLE_SETTINGS,
            ...prev,
            ...cfg,
            jingles: Array.isArray(cfg.jingles) && cfg.jingles.length > 0 ? cfg.jingles : prev.jingles || [],
          }));
        }
      });
      const sb = getSupabaseClient();
      if (sb) {
        void Promise.resolve(
          sb.from('app_settings').select('payload').eq('id', 'admin_settings').maybeSingle()
        )
          .then(({ data: row }) => {
            const data = row?.payload as Partial<AdminSettings> | undefined;
            if (data && typeof data === 'object') {
              setAdminSettings((prev) =>
                applyFallbackAdSettings(
                  {
                    ...DEFAULT_SETTINGS,
                    ...prev,
                    ...data,
                    socialLinks: {
                      ...(DEFAULT_SETTINGS.socialLinks || {}),
                      ...(prev.socialLinks || {}),
                      ...(data.socialLinks || {}),
                    },
                  },
                  fallbackAdsterraStateRef.current
                )
              );
            }
          })
          .catch(() => {});
      }
      return;
    }
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'artist_profiles'), where('followersCount', '>=', 0), limit(500)),
        (snap) => setArtistProfiles(snap.docs.map((d) => d.data() as ArtistProfile)),
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'artist_profiles')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'musicTracks'), where('isPublished', '==', true), limit(350)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as MusicTrack)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setRawPublicTracks(list);
          setLoadingCatalog(false);
        },
        (err) => {
          setLoadingCatalog(false);
          reportFirestoreListenerError(err, OperationType.LIST, 'musicTracks');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'albums'), where('isPublished', '==', true), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as AlbumItem)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setRawPublicAlbums(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'albums')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'playlists'), where('isPublic', '==', true), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as PlaylistItem)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setRawPublicPlaylists(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'playlists')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'videos'), where('isPublished', '==', true), limit(300)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as VideoItem)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setRawPublicVideos(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'videos')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'feedPosts'), where('isSponsored', 'in', [true, false]), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as FeedPost)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setFeedPosts(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'feedPosts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'facebook_post_engagement'), where('likesCount', '>=', 0), limit(250)),
        (snap) => {
          const map: Record<string, { likesCount: number; commentsCount: number }> = {};
          snap.docs.forEach((d) => {
            const data = d.data() as FacebookPostEngagement;
            map[d.id] = {
              likesCount: Math.max(0, Number(data.likesCount || 0)),
              commentsCount: Math.max(0, Number(data.commentsCount || 0)),
            };
          });
          setFbEngagementByPost(map);
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'weekly_top_songs'), where('rank', '>=', 1), where('rank', '<=', 5), limit(15)),
        (snap) => setWeeklyTopSongsStored(snap.docs.map((d) => d.data() as WeeklyTopSongEntry)),
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'weekly_top_songs')
      )
    );

    // Non-secret public branding & navigation config for all visitors
    unsubs.push(
      onSnapshot(
        doc(db, 'publicConfig', 'global'),
        (snap) => {
          if (snap.exists()) {
            setAdminSettings((prev) =>
              applyFallbackAdSettings(
                {
                  ...DEFAULT_SETTINGS,
                  ...prev,
                  ...(snap.data() as Partial<AdminSettings>),
                },
                fallbackAdsterraStateRef.current
              )
            );
          }
        },
        () => {}
      )
    );

    // Public Adsterra fallback configuration doc (active == true allows public read under deployed rules)
    unsubs.push(
      onSnapshot(
        doc(db, 'advertisements', ADSTERRA_CONFIG_DOC_ID),
        (snap) => {
          if (!snap.exists()) return;
          const parsed = parseFallbackAdsterraPayload((snap.data() as Partial<AdvertisementItem>).adCode);
          if (!parsed) return;
          fallbackAdsterraStateRef.current = parsed;
          setAdminSettings((prev) => applyFallbackAdSettings({ ...DEFAULT_SETTINGS, ...prev }, parsed));
        },
        () => {}
      )
    );

    // Hydrate active multi-jingle rotation configuration from public backend
    void fetchJinglesConfigApi().then((cfg) => {
      if (cfg) {
        setJingleSettings((prev) => ({
          ...DEFAULT_JINGLE_SETTINGS,
          ...prev,
          ...cfg,
          jingles: Array.isArray(cfg.jingles) && cfg.jingles.length > 0 ? cfg.jingles : prev.jingles || [],
        }));
      }
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, []);

  // Track & Sync Real-time Permanent Site Views directly from authoritative Server Database
  const mergeServerSiteMetrics = (next: SiteMetrics) => {
    const todayKey = new Date().toISOString().split('T')[0];
    setServerSiteMetrics((prev) => {
      const prevTs = prev.updatedAt ? toMillis(prev.updatedAt) : 0;
      const nextTs = next.updatedAt ? toMillis(next.updatedAt) : 0;
      if (prevTs > 0 && nextTs > 0 && nextTs < prevTs) {
        return prev;
      }
      const nextTotal = Math.max(0, Math.floor(Number(next.totalViews) || 0));
      const sameDay = !next.dayKey || next.dayKey === todayKey;
      const nextDaily = sameDay ? Math.max(0, Math.floor(Number(next.dailyViews) || 0)) : 0;
      const nextUnique = Math.max(0, Math.floor(Number(next.uniqueVisitors ?? next.registeredVisitors) || 0));
      return {
        ...prev,
        ...next,
        totalViews: nextTotal,
        dailyViews: nextDaily,
        yesterdayViews: Math.max(0, Math.floor(Number(next.yesterdayViews) || 0)),
        weeklyViews: Math.max(0, Math.floor(Number(next.weeklyViews ?? nextDaily) || 0)),
        monthlyViews: Math.max(0, Math.floor(Number(next.monthlyViews ?? nextDaily) || 0)),
        registeredVisitors: nextUnique,
        uniqueVisitors: nextUnique,
        activeVisitors:
          typeof next.activeVisitors === 'number' && Number.isFinite(next.activeVisitors)
            ? Math.max(0, Math.floor(next.activeVisitors))
            : Math.max(0, Math.floor(Number(prev.activeVisitors) || 0)),
        dayKey: todayKey,
      };
    });
  };

  const refreshSiteMetrics = async (force = false) => {
    try {
      const sbToken = await getSupabaseAccessToken().catch(() => null);
      const res = await fetch(`/api/analytics/site-views${force ? '?refresh=1' : ''}`, {
        headers: sbToken ? { 'X-Supabase-Access-Token': sbToken } : undefined,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as SiteMetrics | null;
      if (data && typeof data.totalViews === 'number') {
        mergeServerSiteMetrics(data);
      }
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    let active = true;
    let sessionId = '';
    let tabId = '';
    let shouldIncrementServer = true;
    try {
      sessionId = localStorage.getItem('zedvevo_visitor_id') || '';
      if (!sessionId) {
        sessionId = `vis_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        localStorage.setItem('zedvevo_visitor_id', sessionId);
      }
    } catch {
      sessionId = `vis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    }
    try {
      tabId = sessionStorage.getItem('zedvevo_tab_session_id') || '';
      if (!tabId) {
        tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        sessionStorage.setItem('zedvevo_tab_session_id', tabId);
      }
      if (sessionStorage.getItem('zedvevo_tab_view_counted') === '1') {
        shouldIncrementServer = false;
      }
    } catch {
      tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    }

    let retryTimer: number | null = null;
    let visitConfirmed = !shouldIncrementServer;

    const syncServerViews = async (incrementFlag: boolean) => {
      try {
        const sbToken = await getSupabaseAccessToken().catch(() => null);
        const res = await fetch('/api/analytics/site-views', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sbToken ? { 'X-Supabase-Access-Token': sbToken } : {}),
          },
          cache: 'no-store',
          body: JSON.stringify({ sessionId, tabId, increment: incrementFlag }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as SiteMetrics;
        if (active) {
          if (incrementFlag) {
            visitConfirmed = true;
            try {
              sessionStorage.setItem('zedvevo_tab_view_counted', '1');
            } catch {
              // Ignore storage restriction
            }
          }
          mergeServerSiteMetrics(data);
        }
      } catch {
        // Safely retry unconfirmed visits when network recovers
        if (active && incrementFlag && !visitConfirmed && !retryTimer) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (active && !visitConfirmed) void syncServerViews(true);
          }, 5000);
        }
      }
    };

    const sendLeaveBeacon = () => {
      const payload = JSON.stringify({ sessionId, tabId, explicitClose: true });
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([payload], { type: 'application/json' });
          navigator.sendBeacon('/api/analytics/site-views/leave', blob);
          return;
        }
      } catch {
        // Fall through to keepalive fetch
      }
      void fetch('/api/analytics/site-views/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    };

    const handleOnline = () => {
      if (active && document.visibilityState !== 'hidden') void syncServerViews(!visitConfirmed);
    };
    const handleFocus = () => {
      if (active) void syncServerViews(!visitConfirmed);
    };
    const handleVisibility = () => {
      if (!active) return;
      if (document.visibilityState === 'visible') {
        void syncServerViews(!visitConfirmed);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', sendLeaveBeacon);
    window.addEventListener('beforeunload', sendLeaveBeacon);

    void syncServerViews(shouldIncrementServer);
    const heartbeat = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void syncServerViews(!visitConfirmed);
      }
    }, 15000);

    return () => {
      active = false;
      clearInterval(heartbeat);
      if (retryTimer) window.clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', sendLeaveBeacon);
      window.removeEventListener('beforeunload', sendLeaveBeacon);
    };
  }, []);

  // Real-time upload fee synchronization across all open pages (complements SSE & Supabase Realtime)
  useEffect(() => {
    let active = true;
    const syncPublicPricing = async () => {
      try {
        const res = await fetch('/api/public/pricing', { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          songPublishFeeZmw?: number;
          videoPublishFeeZmw?: number;
          albumPublishFeeZmw?: number;
          distributionFeeZmw?: number;
          requireUploadFee?: boolean;
          updatedAt?: string;
        };
        if (
          typeof data.songPublishFeeZmw === 'number' ||
          typeof data.videoPublishFeeZmw === 'number' ||
          typeof data.albumPublishFeeZmw === 'number' ||
          typeof data.distributionFeeZmw === 'number' ||
          typeof data.requireUploadFee === 'boolean'
        ) {
          setAdminSettings((prev) => {
            const nextSong =
              typeof data.songPublishFeeZmw === 'number' && Number.isFinite(data.songPublishFeeZmw)
                ? data.songPublishFeeZmw
                : prev.songPublishFeeZmw;
            const nextVideo =
              typeof data.videoPublishFeeZmw === 'number' && Number.isFinite(data.videoPublishFeeZmw)
                ? data.videoPublishFeeZmw
                : prev.videoPublishFeeZmw ?? nextSong;
            const nextAlbum =
              typeof data.albumPublishFeeZmw === 'number' && Number.isFinite(data.albumPublishFeeZmw)
                ? data.albumPublishFeeZmw
                : prev.albumPublishFeeZmw ?? 75;
            const nextDist =
              typeof data.distributionFeeZmw === 'number' && Number.isFinite(data.distributionFeeZmw)
                ? data.distributionFeeZmw
                : prev.distributionFeeZmw ?? 150;
            const nextReq =
              typeof data.requireUploadFee === 'boolean'
                ? data.requireUploadFee
                : prev.requireUploadFee;
            if (
              prev.songPublishFeeZmw === nextSong &&
              prev.videoPublishFeeZmw === nextVideo &&
              prev.albumPublishFeeZmw === nextAlbum &&
              prev.distributionFeeZmw === nextDist &&
              prev.requireUploadFee === nextReq
            ) {
              return prev;
            }
            const updated: AdminSettings = {
              ...prev,
              songPublishFeeZmw: nextSong,
              videoPublishFeeZmw: nextVideo,
              albumPublishFeeZmw: nextAlbum,
              distributionFeeZmw: nextDist,
              requireUploadFee: nextReq,
            };
            adminSettingsRef.current = updated;
            return updated;
          });
        }
      } catch {
        // Non-fatal
      }
    };

    const onWake = () => {
      if (active && document.visibilityState !== 'hidden') {
        void syncPublicPricing();
      }
    };
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    void syncPublicPricing();
    const timer = window.setInterval(() => {
      if (active && document.visibilityState !== 'hidden') {
        void syncPublicPricing();
      }
    }, 12000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, []);

  const siteMetrics = useMemo<SiteMetrics>(() => {
    const todayKey = new Date().toISOString().split('T')[0];
    const resolvedTotal = Math.max(0, Math.floor(Number(serverSiteMetrics.totalViews) || 0));
    const resolvedDaily =
      serverSiteMetrics.dayKey === todayKey
        ? Math.max(0, Math.floor(Number(serverSiteMetrics.dailyViews) || 0))
        : 0;
    const resolvedVisitors = Math.max(
      0,
      Math.floor(Number(serverSiteMetrics.uniqueVisitors ?? serverSiteMetrics.registeredVisitors) || 0)
    );
    const resolvedActive =
      typeof serverSiteMetrics.activeVisitors === 'number' && Number.isFinite(serverSiteMetrics.activeVisitors)
        ? Math.max(0, Math.floor(serverSiteMetrics.activeVisitors))
        : 0;
    return {
      id: 'global',
      totalViews: resolvedTotal,
      dailyViews: resolvedDaily,
      yesterdayViews: Math.max(0, Math.floor(Number(serverSiteMetrics.yesterdayViews) || 0)),
      weeklyViews: Math.max(0, Math.floor(Number(serverSiteMetrics.weeklyViews ?? resolvedDaily) || 0)),
      monthlyViews: Math.max(0, Math.floor(Number(serverSiteMetrics.monthlyViews ?? resolvedDaily) || 0)),
      registeredVisitors: resolvedVisitors,
      uniqueVisitors: resolvedVisitors,
      appCreatorConnectedDevices: serverSiteMetrics.appCreatorConnectedDevices,
      persistence: serverSiteMetrics.persistence,
      dayKey: todayKey,
      activeVisitors: resolvedActive,
      updatedAt: serverSiteMetrics.updatedAt,
    };
  }, [serverSiteMetrics]);

  // Merge user-owned published uploads with public queries and enforce newest-first order
  const tracks = useMemo(() => {
    const map = new Map<string, MusicTrack>();
    rawPublicTracks.forEach((t) => map.set(t.id, t));
    myTracks.filter((t) => t.isPublished).forEach((t) => map.set(t.id, t));
    return Array.from(map.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }, [rawPublicTracks, myTracks]);

  const albums = useMemo(() => {
    const map = new Map<string, AlbumItem>();
    rawPublicAlbums.forEach((a) => map.set(a.id, a));
    myAlbums.filter((a) => a.isPublished).forEach((a) => map.set(a.id, a));
    return Array.from(map.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }, [rawPublicAlbums, myAlbums]);

  const playlists = useMemo(() => {
    const map = new Map<string, PlaylistItem>();
    rawPublicPlaylists.forEach((p) => map.set(p.id, p));
    myPlaylists.filter((p) => p.isPublic).forEach((p) => map.set(p.id, p));
    return Array.from(map.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }, [rawPublicPlaylists, myPlaylists]);

  const videos = useMemo(() => {
    const map = new Map<string, VideoItem>();
    rawPublicVideos.forEach((v) => map.set(v.id, v));
    myVideos.filter((v) => v.isPublished).forEach((v) => map.set(v.id, v));
    return Array.from(map.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }, [rawPublicVideos, myVideos]);

  // Handle shared deep links for songs, videos, posts, podcasts, episodes, artists, profiles, nominees, and awards
  const clearSharedRoute = () => {
    setSharedRoutePostId(null);
    setSharedRouteTab(null);
    setSharedRouteEntity(null);
  };

  useEffect(() => {
    if (handledDeepLinkRef.current) return;
    if (loadingCatalog) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const path = window.location.pathname || '/';
      const videoMatch = path.match(/^\/(?:share\/)?video\/([^/?#]+)/);
      const postMatch = path.match(/^\/(?:share\/)?post\/([^/?#]+)/);
      const songMatch = path.match(/^\/(?:share\/)?song\/([^/?#]+)/);
      const albumMatch = path.match(/^\/(?:share\/)?album\/([^/?#]+)/);
      const playlistMatch = path.match(/^\/(?:share\/)?playlist\/([^/?#]+)/);
      const podcastMatch = path.match(/^\/(?:share\/)?podcast\/([^/?#]+)/);
      const episodeMatch = path.match(/^\/(?:share\/)?episode\/([^/?#]+)/);
      const artistMatch = path.match(/^\/(?:share\/)?artist\/([^/?#]+)/);
      const profileMatch = path.match(/^\/(?:share\/)?profile\/([^/?#]+)/);
      const nomineeMatch = path.match(/^\/(?:share\/)?(?:awards\/)?nominee\/([^/?#]+)/);
      const awardsMatch = path.match(/^\/(?:share\/)?awards(?:\/([^/?#]+))?\/?$/);

      const videoSlugOrId =
        params.get('shareVideo') ||
        params.get('v') ||
        params.get('watch') ||
        params.get('youtube') ||
        (videoMatch ? decodeURIComponent(videoMatch[1]) : '');
      const postSlugOrId = params.get('sharePost') || (postMatch ? decodeURIComponent(postMatch[1]) : '');
      const songSlugOrId = params.get('shareSong') || (songMatch ? decodeURIComponent(songMatch[1]) : '');
      const albumSlugOrId = params.get('shareAlbum') || (albumMatch ? decodeURIComponent(albumMatch[1]) : '');
      const playlistSlugOrId = params.get('sharePlaylist') || (playlistMatch ? decodeURIComponent(playlistMatch[1]) : '');
      const podcastSlugOrId = params.get('sharePodcast') || (podcastMatch ? decodeURIComponent(podcastMatch[1]) : '');
      const episodeSlugOrId = params.get('shareEpisode') || (episodeMatch ? decodeURIComponent(episodeMatch[1]) : '');
      const artistSlugOrId = params.get('shareArtist') || (artistMatch ? decodeURIComponent(artistMatch[1]) : '');
      const profileSlugOrId = params.get('shareProfile') || (profileMatch ? decodeURIComponent(profileMatch[1]) : '');
      const nomineeSlugOrId = params.get('shareNominee') || (nomineeMatch ? decodeURIComponent(nomineeMatch[1]) : '');
      const awardsSlugOrId =
        params.get('shareAwards') || (awardsMatch && awardsMatch[1] ? decodeURIComponent(awardsMatch[1]) : '');
      const tabParam = params.get('tab');
      const receiptParam = params.get('awardReceipt');

      const hasAnyEntity = Boolean(
        videoSlugOrId ||
          postSlugOrId ||
          songSlugOrId ||
          albumSlugOrId ||
          playlistSlugOrId ||
          podcastSlugOrId ||
          episodeSlugOrId ||
          artistSlugOrId ||
          profileSlugOrId ||
          nomineeSlugOrId ||
          awardsSlugOrId
      );

      if (!hasAnyEntity) {
        const cleanPath = path.replace(/\/+$/, '') || '/';
        if (tabParam === 'awards' || receiptParam || awardsMatch) {
          setSharedRouteTab('awards');
        } else if (cleanPath === '/music' || tabParam === 'music') {
          setSharedRouteTab('music');
        } else if (cleanPath === '/videos' || tabParam === 'videos') {
          setSharedRouteTab('videos');
        } else if (cleanPath === '/podcasts' || tabParam === 'podcasts') {
          setSharedRouteTab('podcasts');
        } else if (cleanPath === '/artists' || tabParam === 'artists') {
          setSharedRouteTab('artists');
        } else if (cleanPath === '/feed' || tabParam === 'feed') {
          setSharedRouteTab('feed');
        } else if (cleanPath === '/upload' || tabParam === 'upload') {
          setSharedRouteTab('upload');
        } else if (cleanPath === '/studio' || tabParam === 'artist_dashboard' || tabParam === 'studio') {
          setSharedRouteTab('artist_dashboard');
        } else if (cleanPath === '/library' || tabParam === 'library') {
          setSharedRouteTab('library');
        } else if (cleanPath === '/video-download' || tabParam === 'video_download') {
          setSharedRouteTab('video_download');
        } else if (cleanPath === '/profile' || tabParam === 'profile') {
          setSharedRouteTab('profile');
        } else if (
          cleanPath === '/distribution' ||
          cleanPath === '/routenote' ||
          tabParam === 'distribution' ||
          tabParam === 'routenote'
        ) {
          setSharedRouteTab('routenote');
        } else if (cleanPath === '/contribute' || tabParam === 'contribute') {
          setSharedRouteTab('contribute');
        } else if (cleanPath === '/admin' || tabParam === 'admin_dashboard' || tabParam === 'admin') {
          setSharedRouteTab('admin_dashboard');
        }
        handledDeepLinkRef.current = true;
        return;
      }

      handledDeepLinkRef.current = true;

      if (videoSlugOrId) {
        setSharedRouteTab('videos');
        const matchedZed = videos.find(
          (v) => v.slug === videoSlugOrId || v.id === videoSlugOrId || v.youtubeId === videoSlugOrId
        );
        if (matchedZed) {
          openVideoInPlayer({ kind: 'zedvevo', id: matchedZed.id });
          return;
        }
        const matchedYt = [...officialZedvevoVideos, ...youtubeDiscoverVideos].find(
          (v) => v.youtubeId === videoSlugOrId
        );
        if (matchedYt) {
          openVideoInPlayer({ kind: 'youtube', video: matchedYt });
          return;
        }
        void resolveShareMetadata('video', videoSlugOrId).then((meta) => {
          const ytId = meta?.youtubeId || (/^[a-zA-Z0-9_-]{11}$/.test(videoSlugOrId) ? videoSlugOrId : '');
          if (meta?.id && videos.some((v) => v.id === meta.id)) {
            openVideoInPlayer({ kind: 'zedvevo', id: meta.id });
          } else if (ytId) {
            const realViews = Number(meta?.views ?? meta?.plays ?? 0);
            const realLikes = Number(meta?.likes ?? 0);
            openVideoInPlayer({
              kind: 'youtube',
              video: {
                youtubeId: ytId,
                title: meta?.title || 'Zedvevo Shared Video',
                description: meta?.description || 'Shared from Zedvevo',
                channelTitle: meta?.creatorName || meta?.authorName || 'Zedvevo Videos',
                thumbnailUrl:
                  meta?.thumbnailUrl ||
                  meta?.ogImageUrl ||
                  meta?.imageUrl ||
                  `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
                duration: meta?.duration || '',
                viewCount: Number.isFinite(realViews) && realViews > 0 ? realViews : 0,
                likeCount: Number.isFinite(realLikes) && realLikes > 0 ? realLikes : 0,
                publishedAt: meta?.releaseDate || '',
                privacyStatus: 'public',
              },
            });
          }
        });
      } else if (postSlugOrId) {
        setSharedRouteTab('feed');
        const matchedPost = feedPosts.find((p) => p.slug === postSlugOrId || p.id === postSlugOrId);
        if (matchedPost) {
          setSharedRoutePostId(matchedPost.id);
        } else {
          void resolveShareMetadata('post', postSlugOrId).then((meta) => {
            if (meta?.id) setSharedRoutePostId(meta.id);
            else setSharedRoutePostId(postSlugOrId);
          });
        }
      } else if (songSlugOrId) {
        setSharedRouteTab('music');
        const matchedTrack = tracks.find((t) => t.slug === songSlugOrId || t.id === songSlugOrId);
        if (matchedTrack) {
          playTrack(matchedTrack, tracks);
        } else {
          void resolveShareMetadata('song', songSlugOrId).then((meta) => {
            if (meta?.id) {
              const found = tracks.find((t) => t.id === meta.id);
              if (found) playTrack(found, tracks);
            }
          });
        }
      } else if (albumSlugOrId) {
        setSharedRouteTab('music');
        const matchedAlbum = albums.find(
          (a) => a.id === albumSlugOrId || makeContentSlug(a.title, a.id) === albumSlugOrId
        );
        if (matchedAlbum) {
          setSharedRouteEntity({ type: 'album', id: matchedAlbum.id });
        } else {
          setSharedRouteEntity({ type: 'album', id: albumSlugOrId });
          void resolveShareMetadata('album', albumSlugOrId).then((meta) => {
            if (meta?.id) setSharedRouteEntity({ type: 'album', id: meta.id });
          });
        }
      } else if (playlistSlugOrId) {
        setSharedRouteTab('music');
        const matchedPlaylist = playlists.find(
          (p) => p.id === playlistSlugOrId || makeContentSlug(p.title, p.id) === playlistSlugOrId
        );
        if (matchedPlaylist) {
          setSharedRouteEntity({ type: 'playlist', id: matchedPlaylist.id });
        } else {
          setSharedRouteEntity({ type: 'playlist', id: playlistSlugOrId });
          void resolveShareMetadata('playlist', playlistSlugOrId).then((meta) => {
            if (meta?.id) setSharedRouteEntity({ type: 'playlist', id: meta.id });
          });
        }
      } else if (podcastSlugOrId) {
        setSharedRouteTab('podcasts');
        const matchedShow = rawPodcasts.find(
          (p) => p.id === podcastSlugOrId || makeContentSlug(p.title, p.id) === podcastSlugOrId
        );
        if (matchedShow) {
          setSharedRouteEntity({ type: 'podcast', id: matchedShow.id });
        } else {
          setSharedRouteEntity({ type: 'podcast', id: podcastSlugOrId });
          void resolveShareMetadata('podcast', podcastSlugOrId).then((meta) => {
            if (meta?.id) setSharedRouteEntity({ type: 'podcast', id: meta.id });
          });
        }
      } else if (episodeSlugOrId) {
        setSharedRouteTab('podcasts');
        const matchedEp = rawPodcastEpisodes.find(
          (ep) => ep.id === episodeSlugOrId || makeContentSlug(ep.title, ep.id) === episodeSlugOrId
        );
        if (matchedEp) {
          setSharedRouteEntity({ type: 'podcast', id: matchedEp.podcastId });
          playPodcastEpisode(matchedEp, rawPodcastEpisodes.filter((e) => e.podcastId === matchedEp.podcastId));
        } else {
          void resolveShareMetadata('episode', episodeSlugOrId).then((meta) => {
            if (meta?.id) {
              const found = rawPodcastEpisodes.find((ep) => ep.id === meta.id);
              if (found) {
                setSharedRouteEntity({ type: 'podcast', id: found.podcastId });
                playPodcastEpisode(found, rawPodcastEpisodes.filter((e) => e.podcastId === found.podcastId));
              }
            }
          });
        }
      } else if (artistSlugOrId || profileSlugOrId) {
        const key = artistSlugOrId || profileSlugOrId;
        const shareKind: ShareContentType = artistSlugOrId ? 'artist' : 'profile';
        setSharedRouteTab('artists');
        const matchedProf = profiles.find(
          (p) =>
            p.uid === key ||
            (p.username && p.username.toLowerCase() === key.toLowerCase()) ||
            makeContentSlug(p.displayName, p.uid) === key
        );
        if (matchedProf) {
          setSharedRouteEntity({ type: shareKind, id: matchedProf.uid });
        } else {
          setSharedRouteEntity({ type: shareKind, id: key });
          void resolveShareMetadata(shareKind, key).then((meta) => {
            if (meta?.id) setSharedRouteEntity({ type: shareKind, id: meta.id });
          });
        }
      } else if (nomineeSlugOrId) {
        setSharedRouteTab('awards');
        const matchedNom = awardNominees.find(
          (n) => n.id === nomineeSlugOrId || makeContentSlug(n.name, n.id) === nomineeSlugOrId
        );
        if (matchedNom) {
          setSharedRouteEntity({ type: 'nominee', id: matchedNom.id });
        } else {
          setSharedRouteEntity({ type: 'nominee', id: nomineeSlugOrId });
          void resolveShareMetadata('nominee', nomineeSlugOrId).then((meta) => {
            if (meta?.id) setSharedRouteEntity({ type: 'nominee', id: meta.id });
          });
        }
      } else if (awardsSlugOrId) {
        setSharedRouteTab('awards');
        const matchedCamp = awardsCampaigns.find(
          (c) => c.id === awardsSlugOrId || makeContentSlug(c.title, c.id) === awardsSlugOrId
        );
        setSharedRouteEntity({ type: 'awards', id: matchedCamp ? matchedCamp.id : awardsSlugOrId });
      }
    } catch {
      handledDeepLinkRef.current = true;
    }
  }, [
    loadingCatalog,
    videos.length,
    tracks.length,
    albums.length,
    playlists.length,
    feedPosts.length,
    rawPodcasts.length,
    rawPodcastEpisodes.length,
    profiles.length,
    awardNominees.length,
    awardsCampaigns.length,
    officialZedvevoVideos.length,
  ]);

  // Role-aware Profiles, Podcasts, Hero Banners, Advertisements listeners
  useEffect(() => {
    if (FIRESTORE_CATALOG_DISCONNECTED) return;
    if (!authReady) return;
    const unsubs: Array<() => void> = [];

    const profilesQ = isAdmin
      ? query(collection(db, 'publicProfiles'), limit(1000))
      : query(
          collection(db, 'publicProfiles'),
          where('role', 'in', ['listener', 'artist', 'creator', 'label', 'influencer']),
          limit(500)
        );
    unsubs.push(
      onSnapshot(
        profilesQ,
        (snap) => setProfiles(snap.docs.map((d) => d.data() as PublicProfile)),
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'publicProfiles')
      )
    );

    const podcastsQ = isAdmin
      ? query(collection(db, 'podcasts'), limit(200))
      : query(collection(db, 'podcasts'), where('isPublished', '==', true), limit(200));
    unsubs.push(
      onSnapshot(
        podcastsQ,
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as PodcastShow)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setRawPodcasts(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'podcasts')
      )
    );

    const episodesQ = isAdmin
      ? query(collection(db, 'podcast_episodes'), limit(350))
      : query(collection(db, 'podcast_episodes'), where('isPublished', '==', true), limit(350));
    unsubs.push(
      onSnapshot(
        episodesQ,
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as PodcastEpisode)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setRawPodcastEpisodes(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'podcast_episodes')
      )
    );

    const bannersQ = isAdmin
      ? query(collection(db, 'heroBanners'), limit(25))
      : query(collection(db, 'heroBanners'), where('active', '==', true), limit(10));
    unsubs.push(
      onSnapshot(
        bannersQ,
        (snap) => setHeroBanners(snap.docs.map((d) => d.data() as HeroBanner)),
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'heroBanners')
      )
    );

    const adsQ = isAdmin
      ? query(collection(db, 'advertisements'), limit(50))
      : query(collection(db, 'advertisements'), where('active', '==', true), limit(30));
    unsubs.push(
      onSnapshot(
        adsQ,
        (snap) => {
          const allDocs = snap.docs.map((d) => d.data() as AdvertisementItem);
          const cfgDoc = allDocs.find((item) => isAdsterraConfigDoc(item));
          if (cfgDoc) {
            const parsed = parseFallbackAdsterraPayload(cfgDoc.adCode);
            if (parsed) {
              fallbackAdsterraStateRef.current = parsed;
              setAdminSettings((prev) => applyFallbackAdSettings({ ...DEFAULT_SETTINGS, ...prev }, parsed));
            }
          }
          setAdvertisements(
            allDocs
              .filter((item) => !isAdsterraConfigDoc(item))
              .map((item) => decodeLegacyAdvertisement(item))
          );
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'advertisements')
      )
    );

    const legacyAdsQ = isAdmin
      ? query(collection(db, 'advertisingCampaigns'), limit(40))
      : query(collection(db, 'advertisingCampaigns'), where('active', '==', true), limit(20));
    unsubs.push(
      onSnapshot(
        legacyAdsQ,
        (snap) => setAds(snap.docs.map((d) => d.data() as AdCampaign)),
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'advertisingCampaigns')
      )
    );

    // Local Awards public/role-aware real-time listeners
    if (!isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'awards_campaigns'), where('status', 'in', ['active', 'paused', 'closed']), limit(50)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as AwardsCampaign)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setAwardsCampaigns(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'awards_campaigns')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'award_categories'), where('campaignId', '>', ''), limit(300)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as AwardCategory)
              .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
            setAwardCategories(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'award_categories')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'award_nominees'), where('status', '==', 'approved'), limit(500)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as AwardNominee)
              .sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0) || a.name.localeCompare(b.name));
            setAwardNominees(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'award_nominees')
        )
      );
    }

    unsubs.push(
      onSnapshot(
        doc(db, 'award_settings', 'global'),
        (snap) => {
          if (snap.exists()) {
            setAwardSettings({ ...DEFAULT_AWARD_SETTINGS, ...(snap.data() as AwardSettings) });
          }
        },
        () => {}
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, isAdmin]);

  // Authenticated User Listeners (disconnected when Supabase is primary to avoid Firebase 429 quota errors)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      if (isAdmin) {
        void fetchAdminAwardsLedger()
          .then((res) => {
            if (!res) return;
            if (res.registrations?.length) setAwardRegistrations(res.registrations);
            if (res.votes?.length) setAwardVotes(res.votes);
            if (res.transactions?.length) setAwardTransactions(res.transactions);
          })
          .catch(() => {});
      }
      return;
    }
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'publicProfiles', uid),
        (snap) => {
          if (snap.exists()) setCurrentProfile(snap.data() as PublicProfile);
        },
        (err) => reportFirestoreListenerError(err, OperationType.GET, `publicProfiles/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) setCurrentPrivateUser(snap.data() as UserPrivate);
        },
        (err) => reportFirestoreListenerError(err, OperationType.GET, `users/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'jingleSettings', 'global'),
        (snap) => {
          if (snap.exists()) {
            setJingleSettings({ ...DEFAULT_JINGLE_SETTINGS, ...(snap.data() as JingleSettings) });
          }
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'musicTracks'), where('artistId', '==', uid), limit(200)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as MusicTrack)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setMyTracks(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'musicTracks')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'albums'), where('artistId', '==', uid), limit(120)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as AlbumItem)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setMyAlbums(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'albums')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'playlists'), where('ownerId', '==', uid), limit(120)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as PlaylistItem)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setMyPlaylists(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'playlists')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'videos'), where('artistId', '==', uid), limit(150)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as VideoItem)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setMyVideos(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'videos')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'artistFollowers'), where('followerId', '==', uid), limit(150)),
        (snap) => {
          setFollowedArtistIds(new Set(snap.docs.map((d) => (d.data() as { artistId: string }).artistId)));
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'artistFollowers')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'trackLikes'), where('userId', '==', uid), limit(150)),
        (snap) => {
          setLegacyLikedTrackIds(new Set(snap.docs.map((d) => (d.data() as { trackId: string }).trackId)));
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'trackLikes')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'likes'), where('userId', '==', uid), limit(200)),
        (snap) => setUnifiedLikes(snap.docs.map((d) => d.data() as UnifiedLike)),
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'likes')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', uid), limit(30)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as NotificationItem)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setNotifications(list);
        },
        (err) => reportFirestoreListenerError(err, OperationType.LIST, 'notifications')
      )
    );

    // Stagger secondary history, upload-job, and heavy admin audit listeners so the initial Listen handshake finishes immediately
    let disposed = false;
    const secondaryTimer = setTimeout(() => {
      if (disposed) return;

      unsubs.push(
        onSnapshot(
          query(collection(db, 'streamingHistory'), where('userId', '==', uid), limit(60)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as StreamingHistoryEntry)
              .sort((a, b) => toMillis(b.playedAt) - toMillis(a.playedAt));
            setStreamingHistory(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'streamingHistory')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'watchHistory'), where('userId', '==', uid), limit(40)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as WatchHistoryEntry)
              .sort((a, b) => toMillis(b.watchedAt) - toMillis(a.watchedAt));
            setWatchHistory(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'watchHistory')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'videoLikes'), where('userId', '==', uid), limit(60)),
          (snap) => setLikedVideoBookmarks(snap.docs.map((d) => d.data() as VideoBookmark)),
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'videoLikes')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'videoDislikes'), where('userId', '==', uid), limit(60)),
          (snap) => setDislikedVideoBookmarks(snap.docs.map((d) => d.data() as VideoBookmark)),
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'savedVideos'), where('userId', '==', uid), limit(60)),
          (snap) => setSavedVideoBookmarks(snap.docs.map((d) => d.data() as VideoBookmark)),
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'savedVideos')
        )
      );

      unsubs.push(
        onSnapshot(
          doc(db, 'userPreferences', uid),
          (snap) => {
            if (snap.exists()) {
              const prefs = { ...DEFAULT_USER_VIDEO_PREFS, ...(snap.data() as UserVideoPreferences) };
              setUserVideoPreferences(prefs);
              try {
                localStorage.setItem(VIDEO_PREFS_STORAGE_KEY, JSON.stringify(prefs));
              } catch {
                // Ignore
              }
            }
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'savedPosts'), where('userId', '==', uid), limit(120)),
          (snap) => {
            const ids = snap.docs.map((d) => (d.data() as SavedPost).postId);
            setSavedPostIds(new Set(ids));
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'savedPosts')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin ? query(collection(db, 'payments'), limit(60)) : query(collection(db, 'payments'), where('userId', '==', uid), limit(30)),
          (snap) => setPayments(snap.docs.map((d) => d.data() as PaymentRecord)),
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'payments')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin ? query(collection(db, 'withdrawals'), limit(60)) : query(collection(db, 'withdrawals'), where('artistId', '==', uid), limit(30)),
          (snap) => setWithdrawals(snap.docs.map((d) => d.data() as WithdrawalRequest)),
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'withdrawals')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin
            ? query(collection(db, 'audioProcessingJobs'), limit(80))
            : query(collection(db, 'audioProcessingJobs'), where('artistId', '==', uid), limit(40)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as AudioProcessingJob)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setAudioProcessingJobs(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'audioProcessingJobs')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin
            ? query(collection(db, 'downloadRecords'), limit(80))
            : query(collection(db, 'downloadRecords'), where('userId', '==', uid), limit(40)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as DownloadRecord)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setDownloadRecords(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'downloadRecords')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin
            ? query(collection(db, 'youtube_upload_jobs'), limit(150))
            : query(collection(db, 'youtube_upload_jobs'), where('artistId', '==', uid), limit(80)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as YouTubeUploadJob)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setYoutubeUploadJobs(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'youtube_upload_jobs')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin
            ? query(collection(db, 'youtube_upload_history'), limit(150))
            : query(collection(db, 'youtube_upload_history'), where('artistId', '==', uid), limit(80)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as YouTubeUploadHistoryEntry)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setYoutubeUploadHistory(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'youtube_upload_history')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin ? query(collection(db, 'uploads'), limit(200)) : query(collection(db, 'uploads'), where('userId', '==', uid), limit(100)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as UploadRecord)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setUploadRecords(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'uploads')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin
            ? query(collection(db, 'upload_payments'), limit(120))
            : query(collection(db, 'upload_payments'), where('userId', '==', uid), limit(60)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as UploadPayment)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setUploadPayments(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'upload_payments')
        )
      );

      unsubs.push(
        onSnapshot(
          isAdmin
            ? query(collection(db, 'upload_processing_jobs'), limit(100))
            : query(collection(db, 'upload_processing_jobs'), where('userId', '==', uid), limit(60)),
          (snap) => {
            const list = snap.docs
              .map((d) => d.data() as UploadProcessingJob)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
            setUploadProcessingJobs(list);
          },
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'upload_processing_jobs')
        )
      );

      if (isAdmin) {
        unsubs.push(
          onSnapshot(
            doc(db, 'adminSettings', 'global'),
            (snap) => {
              if (snap.exists()) {
                setAdminSettings((prev) =>
                  applyFallbackAdSettings(
                    {
                      ...DEFAULT_SETTINGS,
                      ...prev,
                      ...(snap.data() as AdminSettings),
                    },
                    fallbackAdsterraStateRef.current
                  )
                );
              }
            },
            (err) => reportFirestoreListenerError(err, OperationType.GET, 'adminSettings/global')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'users'), limit(1000)),
            (snap) => setAllUsers(snap.docs.map((d) => d.data() as UserPrivate)),
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'users')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'musicTracks'), limit(350)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as MusicTrack)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setAllTracksAdmin(list);
            },
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'musicTracks')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'adminLogs'), limit(80)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AdminLog)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setAdminLogs(list);
            },
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'adminLogs')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'advertisement_analytics'), limit(120)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AdvertisementAnalyticEvent)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setAdAnalyticsEvents(list);
            },
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'advertisement_analytics')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'reports'), limit(120)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as ContentReport)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setReports(list);
            },
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'reports')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'admins'), limit(100)),
            (snap) => setAdminsList(snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<AdminRecord, 'uid'>) }))),
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'admins')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'awards_campaigns'), limit(100)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AwardsCampaign)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setAwardsCampaigns(list);
            },
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'awards_campaigns')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'award_categories'), limit(400)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AwardCategory)
                .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
              setAwardCategories(list);
            },
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'award_categories')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'award_nominees'), limit(600)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AwardNominee)
                .sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0) || a.name.localeCompare(b.name));
              setAwardNominees(list);
            },
            (err) => reportFirestoreListenerError(err, OperationType.LIST, 'award_nominees')
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'award_registrations'), limit(300)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AwardRegistration)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setAwardRegistrations(list);
            },
            () => {}
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'award_votes'), limit(300)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AwardVote)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setAwardVotes(list);
            },
            () => {}
          )
        );
        unsubs.push(
          onSnapshot(
            query(collection(db, 'award_transactions'), limit(300)),
            (snap) => {
              const list = snap.docs
                .map((d) => d.data() as AwardTransaction)
                .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
              setAwardTransactions(list);
            },
            () => {}
          )
        );
        const loadAdminAwardsLedger = async () => {
          try {
            const res = await fetchAdminAwardsLedger();
            if (res) {
              if (res.registrations?.length) setAwardRegistrations(res.registrations);
              if (res.votes?.length) setAwardVotes(res.votes);
              if (res.transactions?.length) setAwardTransactions(res.transactions);
            }
          } catch {
            // Live Firestore listeners already cover awards collections
          }
        };
        void loadAdminAwardsLedger();
      }

      unsubs.push(
        onSnapshot(
          query(collection(db, 'socialConnections'), where('userId', '==', uid), limit(10)),
          (snap) => setSocialConnections(snap.docs.map((d) => d.data() as SocialConnection)),
          (err) => reportFirestoreListenerError(err, OperationType.LIST, 'socialConnections')
        )
      );
    }, 900);

    return () => {
      disposed = true;
      clearTimeout(secondaryTimer);
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser, isAdmin]);

  // Keep signed-in creator/admin lists hydrated from live Supabase catalog arrays
  useEffect(() => {
    if (!FIRESTORE_CATALOG_DISCONNECTED || !firebaseUser) return;
    const uid = firebaseUser.uid;
    setMyTracks(rawPublicTracks.filter((t) => t.artistId === uid));
    setMyAlbums(rawPublicAlbums.filter((a) => a.artistId === uid));
    setMyPlaylists(rawPublicPlaylists.filter((p) => p.ownerId === uid));
    setMyVideos(rawPublicVideos.filter((v) => v.artistId === uid));
    if (isAdmin) {
      setAllTracksAdmin(rawPublicTracks);
    }
    const matchingProfile = profiles.find((p) => p.uid === uid);
    if (matchingProfile) {
      setCurrentProfile((prev) => (prev ? { ...prev, ...matchingProfile } : matchingProfile));
    }
    const emailIsSuperAdmin = Boolean(
      firebaseUser.email && SUPER_ADMIN_EMAILS.has(firebaseUser.email.trim().toLowerCase())
    );
    if (!isAdmin && (emailIsSuperAdmin || String(matchingProfile?.role || '') === 'admin')) {
      setIsAdmin(true);
    }
  }, [firebaseUser, isAdmin, profiles, rawPublicTracks, rawPublicAlbums, rawPublicPlaylists, rawPublicVideos]);

  // Filter published Podcasts & Episodes respecting scheduledAt for listeners
  const nowIso = new Date().toISOString();
  const podcasts = useMemo(
    () =>
      rawPodcasts.filter(
        (p) => p.isPublished && (!p.scheduledAt || p.scheduledAt <= nowIso)
      ),
    [rawPodcasts, nowIso]
  );
  const podcastEpisodes = useMemo(
    () =>
      rawPodcastEpisodes.filter(
        (ep) => ep.isPublished && (!ep.scheduledAt || ep.scheduledAt <= nowIso)
      ),
    [rawPodcastEpisodes, nowIso]
  );

  // Derived Unified Like Sets
  const likedTrackIds = useMemo(() => {
    const s = new Set(legacyLikedTrackIds);
    unifiedLikes.filter((l) => l.targetType === 'song').forEach((l) => s.add(l.targetId));
    return s;
  }, [legacyLikedTrackIds, unifiedLikes]);

  const likedAlbumIds = useMemo(
    () => new Set(unifiedLikes.filter((l) => l.targetType === 'album').map((l) => l.targetId)),
    [unifiedLikes]
  );
  const likedVideoItemIds = useMemo(
    () => new Set(unifiedLikes.filter((l) => l.targetType === 'video').map((l) => l.targetId)),
    [unifiedLikes]
  );
  const likedPodcastIds = useMemo(
    () => new Set(unifiedLikes.filter((l) => l.targetType === 'podcast').map((l) => l.targetId)),
    [unifiedLikes]
  );
  const likedEpisodeIds = useMemo(
    () => new Set(unifiedLikes.filter((l) => l.targetType === 'podcast_episode').map((l) => l.targetId)),
    [unifiedLikes]
  );
  const likedFeedIds = useMemo(
    () => new Set(unifiedLikes.filter((l) => l.targetType === 'feed').map((l) => l.targetId)),
    [unifiedLikes]
  );

  const likedVideoIds = new Set(likedVideoBookmarks.map((b) => b.videoId));
  const dislikedVideoIds = new Set(dislikedVideoBookmarks.map((b) => b.videoId));
  const savedVideoIds = new Set(savedVideoBookmarks.map((b) => b.videoId));

  // Real Weekly Top 5 Songs Ranking Engine
  const weeklyPeriodInfo = useMemo(() => getCurrentWeekWindow(), []);

  const computedWeeklyRankings = useMemo<WeeklyTopSongEntry[]>(() => {
    const { periodId, weekStart, weekEnd, weekStartMs } = weeklyPeriodInfo;
    const weeklyPlaysMap = new Map<string, number>();
    const uniqueListenersMap = new Map<string, Set<string>>();

    streamingHistory.forEach((entry) => {
      if (entry.mediaKind === 'podcast_episode') return;
      const ms = toMillis(entry.playedAt);
      if (ms >= weekStartMs) {
        weeklyPlaysMap.set(entry.trackId, (weeklyPlaysMap.get(entry.trackId) || 0) + 1);
        if (!uniqueListenersMap.has(entry.trackId)) {
          uniqueListenersMap.set(entry.trackId, new Set());
        }
        uniqueListenersMap.get(entry.trackId)!.add(entry.userId);
      }
    });

    return tracks
      .map((t) => {
        const recentHistoryPlays = weeklyPlaysMap.get(t.id) || 0;
        // Combine real track plays from recent release window + user streaming events
        const trackUpdatedMs = toMillis(t.updatedAt) || toMillis(t.createdAt);
        const isActiveThisWeek = trackUpdatedMs >= weekStartMs;
        const weeklyStreams = Math.max(recentHistoryPlays, isActiveThisWeek ? t.plays : 0);
        const uniqueListeners = Math.max(uniqueListenersMap.get(t.id)?.size || 0, weeklyStreams > 0 ? 1 : 0);
        const weeklyLikes = t.likes || 0;
        const score = Number(
          (weeklyStreams * 10 + uniqueListeners * 15 + weeklyLikes * 5 + (t.downloads || 0) * 4 + (t.plays || 0) * 0.25).toFixed(2)
        );
        return {
          id: `${periodId}_${t.id}`,
          periodId,
          weekStart,
          weekEnd,
          rank: 0,
          trackId: t.id,
          title: t.title,
          artistId: t.artistId,
          artistName: t.artistName,
          coverUrl: t.coverUrl,
          weeklyStreams,
          totalStreams: t.plays || 0,
          weeklyLikes,
          uniqueListeners,
          score,
          featured: Boolean(t.featured),
          isOverride: false,
        };
      })
      .sort((a, b) => b.score - a.score || b.totalStreams - a.totalStreams)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [tracks, streamingHistory, weeklyPeriodInfo]);

  const weeklyTop5 = useMemo<WeeklyTopSongEntry[]>(() => {
    const { periodId } = weeklyPeriodInfo;
    const storedForWeek = weeklyTopSongsStored
      .filter((e) => e.periodId === periodId && e.rank >= 1 && e.rank <= 5)
      .sort((a, b) => a.rank - b.rank);

    if (storedForWeek.length > 0) {
      const byRank = new Map<number, WeeklyTopSongEntry>();
      const usedTrackIds = new Set<string>();
      storedForWeek.forEach((entry) => {
        if (!byRank.has(entry.rank)) {
          const liveTrack = tracks.find((t) => t.id === entry.trackId);
          byRank.set(entry.rank, {
            ...entry,
            totalStreams: liveTrack?.plays ?? entry.totalStreams,
            weeklyLikes: liveTrack?.likes ?? entry.weeklyLikes,
          });
          usedTrackIds.add(entry.trackId);
        }
      });
      const fallbackPool = computedWeeklyRankings.filter((r) => !usedTrackIds.has(r.trackId));
      const result: WeeklyTopSongEntry[] = [];
      for (let rank = 1; rank <= 5; rank++) {
        const existing = byRank.get(rank);
        if (existing) {
          result.push(existing);
        } else if (fallbackPool.length > 0) {
          const next = fallbackPool.shift()!;
          result.push({ ...next, rank });
        }
      }
      return result;
    }

    return computedWeeklyRankings.slice(0, 5);
  }, [weeklyTopSongsStored, computedWeeklyRankings, weeklyPeriodInfo, tracks]);

  const resolveAssignedJingleForTrack = (track: MusicTrack): { id: string; title: string; url: string } | null => {
    if (track.mediaKind === 'podcast_episode') return null;
    const settings = jingleSettingsRef.current;
    if (settings.enabled === false) return null;

    // Anti-duplicate guard for legacy pre-mixed tracks that lack a clean originalAudioUrl
    if (!track.originalAudioUrl && track.audioUrl?.includes('/uploads/branded_') && track.jingleApplied) {
      return null;
    }

    if (track.jingleUrl && track.jingleUrl.trim()) {
      return {
        id: track.jingleId || 'track_jingle',
        title: track.jingleTitle || settings.jingleName || 'Zedvevo Intro Jingle',
        url: track.jingleUrl.trim(),
      };
    }

    const activePool = (settings.jingles || []).filter((j) => j.active && j.url?.trim());
    if (activePool.length > 0) {
      if (settings.rotationMode === 'fixed' && settings.activeJingleId) {
        const fixed = activePool.find((j) => j.id === settings.activeJingleId);
        if (fixed) return { id: fixed.id, title: fixed.title, url: fixed.url };
      }
      const pick = activePool[Math.floor(Math.random() * activePool.length)];
      return { id: pick.id, title: pick.title, url: pick.url };
    }

    if (settings.jingleUrl && settings.jingleUrl.trim()) {
      return {
        id: settings.activeJingleId || 'primary_jingle',
        title: settings.jingleName || 'Zedvevo Official Jingle',
        url: settings.jingleUrl.trim(),
      };
    }
    return null;
  };

  const buildAudioCandidates = (track: MusicTrack): string[] => {
    // Prefer the clean un-jinkled originalAudioUrl whenever available so sequential runtime jingle never duplicates
    const raw = [
      track.originalAudioUrl,
      track.audioUrl && track.audioUrl !== track.brandedAudioUrl ? track.audioUrl : '',
      track.audioUrl,
      track.brandedAudioUrl,
    ];
    const isLocalHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const seen = new Set<string>();
    const valid: string[] = [];
    const pushUrl = (u?: string | null) => {
      if (typeof u !== 'string') return;
      const trimmed = u.trim();
      if (!trimmed || trimmed === '#' || seen.has(trimmed)) return;
      if (/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(trimmed)) return;
      seen.add(trimmed);
      valid.push(trimmed);
    };
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || trimmed === '#') continue;
      if (/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(trimmed)) continue;
      const cdnTwin = toSupabaseCdnUrl(trimmed);
      if (cdnTwin && cdnTwin !== trimmed) {
        if (isLocalHost) {
          pushUrl(trimmed);
          pushUrl(cdnTwin);
        } else {
          // On serverless deployments, stream straight from Supabase Storage CDN first and fall back to /uploads
          pushUrl(cdnTwin);
          pushUrl(trimmed);
        }
      } else {
        pushUrl(trimmed);
      }
    }
    return valid;
  };

  const transitionToPendingSong = (attemptId?: number) => {
    const audio = audioRef.current;
    const songCandidates = pendingSongCandidatesRef.current;
    playbackPhaseRef.current = 'song';
    setPlaybackPhase('song');
    setActiveJingleTitle('');

    if (!audio || songCandidates.length === 0) {
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    const nextAttemptId = attemptId ?? (playbackAttemptIdRef.current + 1);
    playbackAttemptIdRef.current = nextAttemptId;
    playbackCandidatesRef.current = songCandidates;
    playbackCandidateIdxRef.current = 0;
    pendingSongCandidatesRef.current = [];

    audio.dataset.attemptId = String(nextAttemptId);
    audio.src = songCandidates[0];
    audio.load();
    audio.volume = volume;
    audio.playbackRate = playbackRateRef.current;
    setCurrentTime(0);
    setDuration(currentTrackRef.current?.durationSec || 0);
    audio.play().catch((err) => {
      handleAudioFailure(err, nextAttemptId);
    });
  };

  const handleAudioFailure = (err?: unknown, attemptId?: number) => {
    const errName = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
    if (errName === 'AbortError') return;

    if (typeof attemptId === 'number' && attemptId !== playbackAttemptIdRef.current) {
      return;
    }

    if (errName === 'NotAllowedError') {
      setIsPlaying(false);
      setPlaybackError('Tap Play to start audio playback.');
      return;
    }

    // If the jingle failed to load/play, skip straight to the song cleanly without blocking playback
    if (playbackPhaseRef.current === 'jingle' && pendingSongCandidatesRef.current.length > 0) {
      playbackAttemptIdRef.current += 1;
      transitionToPendingSong(playbackAttemptIdRef.current);
      return;
    }

    playbackAttemptIdRef.current += 1;
    const nextAttemptId = playbackAttemptIdRef.current;

    const audio = audioRef.current;
    const candidates = playbackCandidatesRef.current;
    const nextIdx = playbackCandidateIdxRef.current + 1;
    if (audio && nextIdx < candidates.length) {
      playbackCandidateIdxRef.current = nextIdx;
      audio.dataset.attemptId = String(nextAttemptId);
      audio.src = candidates[nextIdx];
      audio.load();
      audio.playbackRate = playbackRateRef.current;
      audio.play().catch((fallbackErr) => {
        handleAudioFailure(fallbackErr, nextAttemptId);
      });
      return;
    }

    const currTrackId = currentTrackRef.current?.id || '';
    const currTitle = currentTrackRef.current?.title;
    const vaultAttemptKey = `${currTrackId}|${candidates.join(',')}`;
    if (
      audio &&
      playbackPhaseRef.current === 'song' &&
      candidates.length > 0 &&
      vaultTriedKeyRef.current !== vaultAttemptKey
    ) {
      vaultTriedKeyRef.current = vaultAttemptKey;
      void (async () => {
        for (const candidateUrl of candidates) {
          const rec = await getAudioFromVault(candidateUrl).catch(() => null);
          if (rec && rec.blob && rec.blob.size >= 128) {
            if (playbackAttemptIdRef.current !== nextAttemptId) return;
            if (vaultObjectUrlRef.current) {
              try {
                URL.revokeObjectURL(vaultObjectUrlRef.current);
              } catch {
                // ignore
              }
            }
            const objUrl = URL.createObjectURL(rec.blob);
            vaultObjectUrlRef.current = objUrl;
            const vaultPlayAttempt = playbackAttemptIdRef.current + 1;
            playbackAttemptIdRef.current = vaultPlayAttempt;
            audio.dataset.attemptId = String(vaultPlayAttempt);
            audio.src = objUrl;
            audio.load();
            audio.volume = volume;
            audio.playbackRate = playbackRateRef.current;
            setPlaybackError(null);
            audio.play().catch((vaultErr) => {
              handleAudioFailure(vaultErr, vaultPlayAttempt);
            });
            // Silently restore the missing audio back to Supabase Storage so all visitors can play immediately
            void rehydrateMissingAudioFromVault(candidateUrl).then((rehydrated) => {
              const durableUrl = rehydrated.supabaseUrl || rehydrated.url;
              if (rehydrated.restored && durableUrl && /^https?:\/\//i.test(durableUrl) && currTrackId) {
                const applyRestoredUrl = (prev: MusicTrack[]) =>
                  prev.map((t) =>
                    t.id === currTrackId
                      ? {
                          ...t,
                          originalAudioUrl: t.originalAudioUrl?.includes('/uploads/') ? durableUrl : t.originalAudioUrl || durableUrl,
                          audioUrl: t.audioUrl?.includes('/uploads/') ? durableUrl : t.audioUrl || durableUrl,
                          updatedAt: new Date().toISOString(),
                        }
                      : t
                  );
                setRawPublicTracks(applyRestoredUrl);
                setAllTracksAdmin(applyRestoredUrl);
                setMyTracks(applyRestoredUrl);
              }
            });
            return;
          }
        }
        if (playbackAttemptIdRef.current !== nextAttemptId) return;
        setIsPlaying(false);
        setCurrentTime(0);
        setPlaybackError(
          currTitle
            ? `Unable to play "${currTitle}". The audio file is missing from storage — please re-upload it.`
            : 'Unable to play this audio file.'
        );
      })();
      return;
    }

    setIsPlaying(false);
    setCurrentTime(0);
    setPlaybackError(
      currTitle
        ? `Unable to play "${currTitle}". The audio file is missing from storage — please re-upload it.`
        : 'Unable to play this audio file.'
    );
  };

  // Persistent HTML5 Audio Player Setup
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audioRef.current = audio;

    const handleTimeUpdate = () => setCurrentTime(audio.currentTime);
    const handleLoadedMetadata = () => {
      setDuration(audio.duration || 0);
      audio.playbackRate = playbackRateRef.current;
    };
    const handleAudioElementError = () => {
      if (!audio.getAttribute('src')) return;
      const activeAttempt = Number(audio.dataset.attemptId || '0') || playbackAttemptIdRef.current;
      handleAudioFailure(audio.error || undefined, activeAttempt);
    };
    const handleStalledOrWaiting = () => {
      if (isPlayingRef.current && audio.paused && audio.getAttribute('src')) {
        audio.play().catch(() => {});
      }
    };
    const handleEnded = () => {
      // Strictly complete jingle FIRST, then start the full song automatically
      if (playbackPhaseRef.current === 'jingle' && pendingSongCandidatesRef.current.length > 0) {
        playbackAttemptIdRef.current += 1;
        transitionToPendingSong(playbackAttemptIdRef.current);
        return;
      }

      if (repeatRef.current) {
        // Repeat song only — never re-trigger jingle inside the same repeat loop
        const repeatAttempt = Number(audio.dataset.attemptId || '0') || playbackAttemptIdRef.current;
        playbackPhaseRef.current = 'song';
        setPlaybackPhase('song');
        audio.currentTime = 0;
        audio.play().catch((err) => handleAudioFailure(err, repeatAttempt));
        return;
      }

      const q = queueRef.current;
      const curr = currentTrackRef.current;
      if (!curr || q.length === 0) {
        setIsPlaying(false);
        playbackPhaseRef.current = 'idle';
        setPlaybackPhase('idle');
        return;
      }
      let nextIdx = 0;
      if (shuffleRef.current && q.length > 1) {
        nextIdx = Math.floor(Math.random() * q.length);
      } else {
        const idx = q.findIndex((t) => t.id === curr.id);
        nextIdx = (idx + 1) % q.length;
      }
      const next = q[nextIdx];
      if (next) {
        const songCandidates = buildAudioCandidates(next);
        const jingle = resolveAssignedJingleForTrack(next);
        setCurrentTrack(next);
        currentTrackRef.current = next;
        setPlaybackError(null);
        playbackAttemptIdRef.current += 1;
        const nextAttemptId = playbackAttemptIdRef.current;

        if (songCandidates.length === 0) {
          audio.pause();
          audio.removeAttribute('src');
          setIsPlaying(false);
          playbackPhaseRef.current = 'idle';
          setPlaybackPhase('idle');
          setDuration(0);
          setCurrentTime(0);
          setPlaybackError(`Audio source unavailable for "${next.title}".`);
          return;
        }

        if (jingle && jingle.url && jingleSettingsRef.current.position !== 'end') {
          jinglePlayedSessionKeyRef.current = `${next.id}:${nextAttemptId}`;
          playbackPhaseRef.current = 'jingle';
          setPlaybackPhase('jingle');
          setActiveJingleTitle(jingle.title);
          pendingSongCandidatesRef.current = songCandidates;
          playbackCandidatesRef.current = [jingle.url];
          playbackCandidateIdxRef.current = 0;
          audio.dataset.attemptId = String(nextAttemptId);
          audio.src = jingle.url;
        } else {
          playbackPhaseRef.current = 'song';
          setPlaybackPhase('song');
          setActiveJingleTitle('');
          pendingSongCandidatesRef.current = [];
          playbackCandidatesRef.current = songCandidates;
          playbackCandidateIdxRef.current = 0;
          audio.dataset.attemptId = String(nextAttemptId);
          audio.src = songCandidates[0];
        }
        audio.load();
        audio.playbackRate = playbackRateRef.current;
        audio.play().catch((err) => handleAudioFailure(err, nextAttemptId));
      }
    };

    const handleGlobalPauseAudio = () => {
      if (audio && !audio.paused) {
        audio.pause();
        setIsPlaying(false);
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('error', handleAudioElementError);
    audio.addEventListener('stalled', handleStalledOrWaiting);
    audio.addEventListener('waiting', handleStalledOrWaiting);
    audio.addEventListener('ended', handleEnded);
    window.addEventListener('zedvevo:pause-audio', handleGlobalPauseAudio);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('error', handleAudioElementError);
      audio.removeEventListener('stalled', handleStalledOrWaiting);
      audio.removeEventListener('waiting', handleStalledOrWaiting);
      audio.removeEventListener('ended', handleEnded);
      window.removeEventListener('zedvevo:pause-audio', handleGlobalPauseAudio);
    };
  }, []);

  // Auth Actions
  const formatFirebaseAuthError = (
    err: unknown,
    context: 'auth' | 'reset' | 'password' = 'auth'
  ): string => {
    const errObj = (err && typeof err === 'object' ? err : null) as
      | { code?: unknown; message?: unknown; error_description?: unknown; error?: unknown }
      | null;
    const code = typeof errObj?.code === 'string' ? errObj.code.trim() : '';
    const rawMsg =
      err instanceof Error
        ? err.message
        : typeof err === 'string'
        ? err
        : typeof errObj?.message === 'string'
        ? errObj.message
        : typeof errObj?.error_description === 'string'
        ? errObj.error_description
        : typeof errObj?.error === 'string'
        ? errObj.error
        : '';
    const trimmedRaw = rawMsg.trim();
    const message =
      !trimmedRaw ||
      trimmedRaw === '{}' ||
      trimmedRaw === '[object Object]' ||
      trimmedRaw.toLowerCase() === 'null' ||
      trimmedRaw.toLowerCase() === 'undefined'
        ? ''
        : trimmedRaw;
    const lowerMsg = message.toLowerCase();
    if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
      return 'Email & password sign-in is currently unavailable. Please contact support.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Invalid email or password. If you previously signed up with Google, tap "Send Password Setup / Reset Email" below to set your email password.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'An account with this email already exists. Switch to Sign In or use Forgot Password to set your password.';
    }
    if (code === 'auth/too-many-requests' || code === 'over_request_rate_limit') {
      return 'Too many attempts. Wait a few minutes or try again shortly.';
    }
    if (code === 'over_email_send_rate_limit') {
      return 'Password reset email limit reached. Please wait a while before trying again (or configure Custom SMTP in Admin -> System Operations).';
    }
    if (code === 'auth/user-disabled') {
      return 'This account has been suspended. Please contact Zedvevo support.';
    }
    if (code === 'auth/weak-password' || code === 'weak_password') {
      return 'Password must be at least 6 characters.';
    }
    if (code === 'auth/missing-password') {
      return 'Please enter your password.';
    }
    if (code === 'auth/invalid-email') {
      return 'Please enter a valid email address.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while connecting to the authentication service. Check your connection and try again.';
    }
    if (code === 'auth/unauthorized-domain' || code === 'auth/unauthorized-continue-uri') {
      return 'This domain is not authorized for email auth links yet. Try resetting your password from the main app domain.';
    }
    if (message && !lowerMsg.startsWith('firebase:')) {
      return message;
    }
    if (context === 'reset') {
      return code
        ? `Unable to send password reset email (${code}). Ensure SMTP is configured in Admin -> System Operations or Supabase Dashboard -> Authentication -> SMTP Settings.`
        : 'Unable to send password reset email. The mail server returned an empty response ({}). Configure Custom SMTP in Admin -> System Operations -> Email Delivery & SMTP Settings.';
    }
    if (context === 'password') {
      return code
        ? `Unable to update your password (${code}). Please try again.`
        : 'Unable to update your password. Please try again.';
    }
    if (code) {
      return `Unable to complete sign in (${code}). Please check your details and try again.`;
    }
    return 'Unable to complete sign in. Please check your details and try again.';
  };

  const signInWithEmail = async (email: string, password: string) => {
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      await bootstrapVerifiedUserDocs(cred.user).catch(() => {});
      void recordActivityLog({
        actionType: 'user_login',
        affectedRecordId: cred.user.uid,
        targetType: 'user',
        details: `Signed in (${cred.user.email || cred.user.uid})`,
      });
      setIsAuthModalOpen(false);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  };

  const signInWithGoogle = async (oauthDraft?: {
    role?: AccountRole;
    fullName?: string;
    artistName?: string;
    genre?: string;
    country?: string;
    city?: string;
    bio?: string;
  }) => {
    setAuthModalError('');
    try {
      if (oauthDraft?.role) {
        const VALID_ROLES: AccountRole[] = ['listener', 'artist', 'creator', 'label', 'influencer'];
        if (VALID_ROLES.includes(oauthDraft.role)) {
          const payload: PendingOAuthDraft = {
            role: oauthDraft.role,
            ...(oauthDraft.fullName ? { fullName: oauthDraft.fullName.trim().slice(0, 120) } : {}),
            ...(oauthDraft.artistName ? { artistName: oauthDraft.artistName.trim().slice(0, 120) } : {}),
            ...(oauthDraft.genre ? { genre: oauthDraft.genre.trim().slice(0, 80) } : {}),
            ...(oauthDraft.country ? { country: oauthDraft.country.trim().slice(0, 80) } : {}),
            ...(oauthDraft.city ? { city: oauthDraft.city.trim().slice(0, 80) } : {}),
            ...(oauthDraft.bio ? { bio: oauthDraft.bio.trim().slice(0, 1000) } : {}),
            createdAt: Date.now(),
          };
          try {
            localStorage.setItem(PENDING_OAUTH_REG_KEY, JSON.stringify(payload));
          } catch {
            // Ignore storage errors
          }
        }
      }
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      if (auth.currentUser) {
        await bootstrapVerifiedUserDocs(auth.currentUser).catch(() => {});
        void recordActivityLog({
          actionType: 'user_login',
          affectedRecordId: auth.currentUser.uid,
          targetType: 'user',
          details: `Signed in with Google (${auth.currentUser.email || auth.currentUser.uid})`,
        });
      }
    } catch (err) {
      try {
        localStorage.removeItem(PENDING_OAUTH_REG_KEY);
      } catch {
        // Ignore storage errors
      }
      throw new Error(formatFirebaseAuthError(err));
    }
  };

  const completeGoogleOnboarding = async (params: {
    role: AccountRole;
    displayName?: string;
    artistName?: string;
    genre?: string;
    country?: string;
    city?: string;
    bio?: string;
  }) => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in with Google first.');
    const VALID_ROLES: AccountRole[] = ['listener', 'artist', 'creator', 'label', 'influencer'];
    const safeRole: AccountRole = VALID_ROLES.includes(params.role) ? params.role : 'listener';
    const isCreatorRole = safeRole !== 'listener';
    const safeDisplayName = (
      (isCreatorRole ? params.artistName || params.displayName : params.displayName) ||
      currentProfile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'Zedvevo Member'
    )
      .trim()
      .slice(0, 120) || 'Zedvevo Member';
    const safeGenre = (params.genre ?? currentProfile?.genre ?? '').trim().slice(0, 80);
    const safeCountry = (params.country ?? currentProfile?.country ?? '').trim().slice(0, 80);
    const safeCity = (params.city ?? currentProfile?.city ?? '').trim().slice(0, 80);
    const safeBio = (params.bio ?? currentProfile?.bio ?? '').trim().slice(0, 1000);
    const safeAvatarUrl = (currentProfile?.avatarUrl || user.photoURL || '').trim().slice(0, 2048);
    const safeEmail = (user.email || currentProfile?.contactEmail || '').trim().toLowerCase();
    const locationStr = [safeCity, safeCountry].filter(Boolean).join(', ').slice(0, 120) || undefined;
    const nowIso = new Date().toISOString();

    const nextProfile: PublicProfile = {
      ...(currentProfile || {
        uid: user.uid,
        displayName: safeDisplayName,
        verified: false,
        followersCount: 0,
        followingCount: 0,
      }),
      uid: user.uid,
      displayName: safeDisplayName,
      role: safeRole,
      avatarUrl: safeAvatarUrl || undefined,
      bio: safeBio || undefined,
      genre: safeGenre || undefined,
      country: safeCountry || undefined,
      city: safeCity || undefined,
      location: locationStr,
      contactEmail: safeEmail || undefined,
      onboardingCompleted: true,
    };

    const profilePayload: Record<string, unknown> = {
      ...(nextProfile as unknown as Record<string, unknown>),
      id: user.uid,
      uid: user.uid,
      createdAt: currentProfile?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const artistPayload: ArtistProfile | null = isCreatorRole
      ? {
          uid: user.uid,
          artistName: (params.artistName || safeDisplayName).trim().slice(0, 120) || safeDisplayName,
          genre: safeGenre || 'Music',
          country: safeCountry || 'Zambia',
          city: safeCity || 'Lusaka',
          bio: safeBio,
          avatarUrl: safeAvatarUrl,
          verified: Boolean(nextProfile.verified),
          followersCount: nextProfile.followersCount || 0,
          followingCount: nextProfile.followingCount || 0,
        }
      : null;

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const pubRes = await syncOwnItemToSupabase('public_profiles', profilePayload);
      if (artistPayload) {
        await syncOwnItemToSupabase('artist_profiles', {
          ...(artistPayload as unknown as Record<string, unknown>),
          id: user.uid,
          uid: user.uid,
          createdAt: nowIso,
          updatedAt: nowIso,
        }).catch(() => {});
      }
      const autoRes = await autoFollowAdminsInSupabase({
        profile: profilePayload,
        ...(artistPayload
          ? {
              artistProfile: {
                ...(artistPayload as unknown as Record<string, unknown>),
                id: user.uid,
                uid: user.uid,
              },
            }
          : {}),
      });
      if (!pubRes.ok && !autoRes.ok) {
        throw new Error(pubRes.error || autoRes.error || 'Could not save your account to the database.');
      }
      if (autoRes.ok && Array.isArray(autoRes.followingIds) && autoRes.followingIds.length > 0) {
        const syncedFollowing = new Set<string>(autoRes.followingIds);
        setFollowedArtistIds(syncedFollowing);
        writeFollowedIdsLocal(user.uid, syncedFollowing);
        nextProfile.followingIds = autoRes.followingIds;
        nextProfile.followingCount = Math.max(autoRes.followingIds.length, autoRes.followingCount ?? 0);
      }
    }

    setCurrentProfile(nextProfile);
    setCurrentPrivateUser((prev) =>
      prev
        ? { ...prev, displayName: safeDisplayName, role: safeRole, email: safeEmail || prev.email }
        : {
            uid: user.uid,
            email: safeEmail,
            displayName: safeDisplayName,
            role: safeRole,
            isSubscribed: false,
            suspended: false,
          }
    );
    setProfiles((prev) =>
      prev.some((p) => p.uid === user.uid)
        ? prev.map((p) => (p.uid === user.uid ? { ...p, ...nextProfile } : p))
        : [nextProfile, ...prev]
    );
    if (artistPayload) {
      setArtistProfiles((prev) =>
        prev.some((a) => a.uid === user.uid)
          ? prev.map((a) => (a.uid === user.uid ? { ...a, ...artistPayload } : a))
          : [artistPayload, ...prev]
      );
    }
    writeAuthProfileCache(user.uid, nextProfile, isAdmin);
    void updateProfile(user, { displayName: safeDisplayName }).catch(() => {});
    try {
      localStorage.removeItem(PENDING_OAUTH_REG_KEY);
    } catch {
      // Ignore storage error
    }
    void recordActivityLog({
      actionType: 'role_changed',
      affectedRecordId: user.uid,
      targetType: 'user',
      newValues: { role: safeRole, displayName: safeDisplayName, provider: 'google' },
      details: `Completed Google account setup as ${safeRole} (${safeEmail || user.uid})`,
    });
    setIsAuthModalOpen(false);
    setAuthModalMode('login');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('zedvevo:auth-redirect', {
          detail: { role: safeRole, isAdmin },
        })
      );
    }
  };

  const signUpWithEmail = async (params: {
    email: string;
    password: string;
    fullName: string;
    role: AccountRole;
    artistName?: string;
    genre?: string;
    country?: string;
    city?: string;
    bio?: string;
    photoFile?: File | null;
  }) => {
    if (adminSettings.allowRegistrations === false) {
      throw new Error('New account registrations are temporarily paused by the administrator.');
    }
    const cleanEmail = params.email.trim().toLowerCase();
    signupInProgressRef.current = true;
    let credUser: User | null = null;
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
      credUser = cred.user;
    } catch (err) {
      signupInProgressRef.current = false;
      throw new Error(formatFirebaseAuthError(err));
    }

    // Account is created & user is now signed in by Firebase Auth — finalize profile cleanly without throwing bogus auth errors
    try {
      const isCreatorRole =
        params.role === 'artist' ||
        params.role === 'creator' ||
        params.role === 'label' ||
        params.role === 'influencer';
      const chosenName = (
        isCreatorRole ? params.artistName || params.fullName : params.fullName
      )
        .trim()
        .slice(0, 120) || 'Zedvevo Member';

      let avatarUrl = '';
      if (params.photoFile) {
        try {
          const uploaded = await uploadDeviceFile(params.photoFile);
          avatarUrl = uploaded.url;
        } catch {
          // Optional avatar upload failure should not block account creation or auto-login
        }
      }

      const draft: PendingRegistrationDraft = {
        uid: credUser.uid,
        fullName: params.fullName.trim().slice(0, 120) || chosenName,
        role: params.role,
        artistName: (params.artistName || params.fullName).trim().slice(0, 120) || chosenName,
        genre: (params.genre || '').trim().slice(0, 80),
        country: (params.country || '').trim().slice(0, 80),
        city: (params.city || '').trim().slice(0, 80),
        bio: (params.bio || '').trim().slice(0, 1000),
        avatarUrl,
      };
      try {
        localStorage.setItem('zedvevo_pending_reg', JSON.stringify(draft));
      } catch {
        // Ignore storage failure
      }

      // Immediately update UI session state so the newly created user sees themselves logged in right away
      void triggerPushEventApi({
        category: 'registration',
        title: `New ${params.role === 'listener' ? 'User' : params.role.charAt(0).toUpperCase() + params.role.slice(1)} Registered`,
        body: `${chosenName} (${cleanEmail}) joined Zedvevo.`,
        url: '/admin',
      });
      const immediateProfile: PublicProfile = {
        uid: credUser.uid,
        displayName: chosenName,
        role: params.role,
        avatarUrl: avatarUrl || credUser.photoURL || '',
        bio: draft.bio,
        genre: draft.genre,
        country: draft.country,
        city: draft.city,
        location: [draft.city, draft.country].filter(Boolean).join(', ') || undefined,
        verified: false,
        followersCount: 0,
        followingCount: 0,
      };
      setFirebaseUser(credUser);
      setCurrentProfile(immediateProfile);
      setCurrentPrivateUser({
        uid: credUser.uid,
        email: cleanEmail,
        displayName: chosenName,
        role: params.role,
        isSubscribed: false,
        suspended: false,
      });
      setAuthReady(true);
      setIsAuthModalOpen(false);

      await updateProfile(credUser, {
        displayName: chosenName,
        photoURL: avatarUrl || undefined,
      }).catch(() => {});

      // Auto-follow all admin accounts immediately in state and Supabase
      const localAdminIds = profiles
        .filter((p) => {
          const email = String(p.contactEmail || '').trim().toLowerCase();
          const roleStr = String(p.role || '').trim().toLowerCase();
          return p.uid !== credUser!.uid && (roleStr === 'admin' || (email && SUPER_ADMIN_EMAILS.has(email)));
        })
        .map((p) => p.uid);
      if (localAdminIds.length > 0) {
        const initialFollowing = new Set<string>(localAdminIds);
        setFollowedArtistIds(initialFollowing);
        writeFollowedIdsLocal(credUser.uid, initialFollowing);
        setCurrentProfile((prev) =>
          prev ? { ...prev, followingIds: localAdminIds, followingCount: localAdminIds.length } : prev
        );
      }

      await bootstrapVerifiedUserDocs(credUser, draft).catch((err) => {
        if (!FIRESTORE_CATALOG_DISCONNECTED) {
          reportFirestoreListenerError(err, OperationType.WRITE, `users/${credUser!.uid}`);
        }
      });

      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const artistPayload = isCreatorRole
          ? {
              uid: credUser.uid,
              id: credUser.uid,
              artistName: chosenName,
              genre: draft.genre || 'Music',
              country: draft.country || 'Zambia',
              city: draft.city || 'Lusaka',
              bio: draft.bio || '',
              avatarUrl: avatarUrl || '',
              verified: false,
              followersCount: 0,
              followingCount: localAdminIds.length,
            }
          : undefined;
        const autoRes = await autoFollowAdminsInSupabase({
          profile: {
            ...immediateProfile,
            id: credUser.uid,
            followingIds: localAdminIds,
            followingCount: localAdminIds.length,
          },
          ...(artistPayload ? { artistProfile: artistPayload } : {}),
        });
        if (autoRes.ok && Array.isArray(autoRes.followingIds) && autoRes.followingIds.length > 0) {
          const syncedFollowing = new Set<string>(autoRes.followingIds);
          setFollowedArtistIds(syncedFollowing);
          writeFollowedIdsLocal(credUser.uid, syncedFollowing);
          setCurrentProfile((prev) =>
            prev
              ? {
                  ...prev,
                  followingIds: autoRes.followingIds,
                  followingCount: autoRes.followingCount ?? autoRes.followingIds!.length,
                }
              : prev
          );
        }
      }

      void recordActivityLog({
        actionType: 'user_registered',
        affectedRecordId: credUser.uid,
        targetType: 'user',
        newValues: { email: cleanEmail, displayName: chosenName, role: params.role },
        details: `Registered new ${params.role} account (${cleanEmail})`,
      });
    } finally {
      signupInProgressRef.current = false;
    }
  };

  const sendPasswordReset = async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err, 'reset'));
    }
  };

  const resetPasswordFromRecovery = async (newPassword: string) => {
    if (!newPassword || newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    try {
      await completePasswordRecovery(newPassword);
      setFirebaseUser(auth.currentUser);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err, 'password'));
    }
  };

  const setOrUpdateAccountPassword = async (newPassword: string, currentPassword?: string) => {
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('Please sign in first.');
    }
    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    const usesPassword = user.providerData.some(
      (p) => p.providerId === 'password' || p.providerId === 'email'
    );
    try {
      if (!usesPassword) {
        const credential = EmailAuthProvider.credential(user.email, newPassword);
        await linkWithCredential(user, credential);
        await user.reload();
        setFirebaseUser(auth.currentUser);
        return;
      }
      if (currentPassword) {
        const cred = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, cred);
      }
      await updatePassword(user, newPassword);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/requires-recent-login' || code === 'reauthentication_needed') {
        throw new Error('For security, please enter your current password or sign out and back in before updating your password.');
      }
      throw new Error(formatFirebaseAuthError(err, 'password'));
    }
  };

  const signOutUser = async () => {
    await signOut(auth);
  };

  const updateMyAccountRole = async (role: AccountRole) => {
    if (!firebaseUser) throw new Error('Sign in required.');
    const ALLOWED_ACCOUNT_ROLES: AccountRole[] = ['listener', 'artist', 'creator', 'label', 'influencer'];
    if (!ALLOWED_ACCOUNT_ROLES.includes(role)) {
      throw new Error('Invalid role selection. Administrator privileges cannot be self-assigned.');
    }
    const uid = firebaseUser.uid;
    const previousRole = currentProfile?.role || currentPrivateUser?.role || 'listener';
    const fallbackName =
      currentProfile?.displayName ||
      currentPrivateUser?.displayName ||
      firebaseUser.displayName ||
      (firebaseUser.email ? firebaseUser.email.split('@')[0] : '') ||
      'Zedvevo Member';
    const fallbackEmail = (firebaseUser.email || currentPrivateUser?.email || currentProfile?.contactEmail || '').trim().toLowerCase();

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nowIso = new Date().toISOString();
      const nextProfile: PublicProfile = {
        ...(currentProfile || {
          uid,
          displayName: fallbackName,
          verified: false,
          followersCount: 0,
          followingCount: 0,
        }),
        uid,
        displayName: currentProfile?.displayName || fallbackName,
        contactEmail: currentProfile?.contactEmail || fallbackEmail || undefined,
        role,
      };
      const pubRes = await syncOwnItemToSupabase('public_profiles', {
        ...(nextProfile as unknown as Record<string, unknown>),
        id: uid,
        uid,
        updatedAt: nowIso,
      });
      if (!pubRes.ok) {
        throw new Error(pubRes.error || 'Could not update role in Supabase.');
      }

      if (role !== 'listener' && !artistProfiles.some((ap) => ap.uid === uid)) {
        const artistPayload: ArtistProfile = {
          uid,
          artistName: fallbackName,
          genre: currentProfile?.genre || 'Music',
          country: currentProfile?.country || 'Zambia',
          city: currentProfile?.city || 'Lusaka',
          bio: currentProfile?.bio || '',
          avatarUrl: currentProfile?.avatarUrl || firebaseUser.photoURL || '',
          verified: Boolean(currentProfile?.verified ?? false),
          followersCount: currentProfile?.followersCount || 0,
          followingCount: currentProfile?.followingCount || 0,
        };
        setArtistProfiles((prev) =>
          prev.some((ap) => ap.uid === uid) ? prev : [artistPayload, ...prev]
        );
        await syncOwnItemToSupabase('artist_profiles', {
          ...(artistPayload as unknown as Record<string, unknown>),
          id: uid,
          uid,
          updatedAt: nowIso,
        });
      }

      setCurrentProfile(nextProfile);
      setCurrentPrivateUser((prev) =>
        prev
          ? { ...prev, role }
          : {
              uid,
              email: fallbackEmail,
              displayName: fallbackName,
              role,
              isSubscribed: false,
              suspended: false,
            }
      );
      setProfiles((prev) =>
        prev.some((p) => p.uid === uid)
          ? prev.map((p) => (p.uid === uid ? { ...p, role } : p))
          : [nextProfile, ...prev]
      );
      setAllUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, role } : u)));
      writeAuthProfileCache(uid, nextProfile, isAdmin);

      await recordActivityLog({
        actionType: 'role_changed',
        affectedRecordId: uid,
        targetType: 'user',
        previousValues: { role: previousRole },
        newValues: { role },
        details: `Account role updated from ${previousRole} to ${role}`,
      });
      return;
    }

    try {
      const [pubSnap, userSnap] = await Promise.all([
        getDoc(doc(db, 'publicProfiles', uid)).catch(() => null),
        getDoc(doc(db, 'users', uid)).catch(() => null),
      ]);

      const batch = writeBatch(db);
      if (pubSnap?.exists()) {
        batch.update(doc(db, 'publicProfiles', uid), { role, updatedAt: serverTimestamp() });
      } else {
        batch.set(
          doc(db, 'publicProfiles', uid),
          cleanObject({
            uid,
            displayName: fallbackName,
            role,
            avatarUrl: currentProfile?.avatarUrl || firebaseUser.photoURL || undefined,
            bio: currentProfile?.bio,
            genre: currentProfile?.genre,
            country: currentProfile?.country,
            city: currentProfile?.city,
            location: currentProfile?.location,
            contactEmail: fallbackEmail || undefined,
            verified: Boolean(currentProfile?.verified ?? false),
            followersCount: currentProfile?.followersCount ?? 0,
            followingCount: currentProfile?.followingCount ?? 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }

      if (userSnap?.exists()) {
        batch.update(doc(db, 'users', uid), { role, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'users', uid), {
          uid,
          email: fallbackEmail || `${uid}@users.zedvevo.xyz`,
          displayName: fallbackName,
          role,
          isSubscribed: Boolean(currentPrivateUser?.isSubscribed ?? false),
          suspended: Boolean(currentPrivateUser?.suspended ?? false),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      if (role !== 'listener' && !artistProfiles.some((ap) => ap.uid === uid)) {
        const artistPayload: ArtistProfile = {
          uid,
          artistName: fallbackName,
          genre: currentProfile?.genre || 'Music',
          country: currentProfile?.country || 'Zambia',
          city: currentProfile?.city || 'Lusaka',
          bio: currentProfile?.bio || '',
          avatarUrl: currentProfile?.avatarUrl || firebaseUser.photoURL || '',
          verified: Boolean(currentProfile?.verified ?? false),
          followersCount: currentProfile?.followersCount || 0,
          followingCount: currentProfile?.followingCount || 0,
        };
        await setDoc(
          doc(db, 'artist_profiles', uid),
          cleanObject({
            ...artistPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          { merge: true }
        ).catch(() => {});
        setArtistProfiles((prev) =>
          prev.some((ap) => ap.uid === uid) ? prev : [artistPayload, ...prev]
        );
        void syncOwnItemToSupabase('artist_profiles', {
          ...(artistPayload as unknown as Record<string, unknown>),
          id: uid,
          updatedAt: new Date().toISOString(),
        });
      }

      const nextProfile: PublicProfile = {
        ...(currentProfile || {
          uid,
          displayName: fallbackName,
          verified: false,
          followersCount: 0,
          followingCount: 0,
        }),
        uid,
        role,
      };
      setCurrentProfile(nextProfile);
      setCurrentPrivateUser((prev) =>
        prev
          ? { ...prev, role }
          : {
              uid,
              email: fallbackEmail,
              displayName: fallbackName,
              role,
              isSubscribed: false,
              suspended: false,
            }
      );
      setProfiles((prev) =>
        prev.some((p) => p.uid === uid)
          ? prev.map((p) => (p.uid === uid ? { ...p, role } : p))
          : [nextProfile, ...prev]
      );
      setAllUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, role } : u)));
      writeAuthProfileCache(uid, nextProfile, isAdmin);

      void syncOwnItemToSupabase('public_profiles', {
        ...(nextProfile as unknown as Record<string, unknown>),
        id: uid,
        updatedAt: new Date().toISOString(),
      });

      await recordActivityLog({
        actionType: 'role_changed',
        affectedRecordId: uid,
        targetType: 'user',
        previousValues: { role: previousRole },
        newValues: { role },
        details: `Account role updated from ${previousRole} to ${role}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
    }
  };

  const updateMyProfile = async (
    updates: Partial<
      Pick<
        PublicProfile,
        'displayName' | 'username' | 'bio' | 'location' | 'country' | 'city' | 'genre' | 'avatarUrl' | 'coverUrl' | 'contactEmail' | 'contactPhone' | 'socialLinks' | 'youtubeChannelUrl' | 'youtubeChannelId'
      >
    >
  ) => {
    if (!firebaseUser) throw new Error('Sign in required.');
    const uid = firebaseUser.uid;
    const prevSnapshot = currentProfile
      ? {
          displayName: currentProfile.displayName,
          bio: currentProfile.bio,
          genre: currentProfile.genre,
          location: currentProfile.location,
          avatarUrl: currentProfile.avatarUrl,
        }
      : undefined;

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nowIso = new Date().toISOString();
      const existingArtistForPreserve = artistProfiles.find((ap) => ap.uid === uid);
      const preservedAvatarUrl =
        updates.avatarUrl !== undefined
          ? updates.avatarUrl
          : (currentProfile?.avatarUrl || existingArtistForPreserve?.avatarUrl || '').trim() || undefined;
      const mergedSocialLinks =
        updates.socialLinks !== undefined
          ? {
              ...(currentProfile?.socialLinks || {}),
              ...updates.socialLinks,
              ...(updates.socialLinks.youtube === undefined && currentProfile?.socialLinks?.youtube
                ? { youtube: currentProfile.socialLinks.youtube }
                : {}),
            }
          : currentProfile?.socialLinks;
      const nextProfile: PublicProfile = {
        ...(currentProfile || {
          uid,
          displayName: updates.displayName || firebaseUser.displayName || 'Zedvevo Member',
          role: currentPrivateUser?.role || 'listener',
          verified: false,
          followersCount: 0,
          followingCount: 0,
        }),
        ...updates,
        ...(mergedSocialLinks ? { socialLinks: mergedSocialLinks } : {}),
        ...(preservedAvatarUrl !== undefined ? { avatarUrl: preservedAvatarUrl } : {}),
        uid,
      };
      const pubRes = await syncOwnItemToSupabase('public_profiles', {
        ...(nextProfile as unknown as Record<string, unknown>),
        id: uid,
        uid,
        updatedAt: nowIso,
      });
      if (!pubRes.ok) {
        throw new Error(pubRes.error || 'Could not save profile changes to Supabase.');
      }

      setCurrentProfile(nextProfile);
      setProfiles((prev) =>
        prev.some((p) => p.uid === uid)
          ? prev.map((p) => (p.uid === uid ? nextProfile : p))
          : [nextProfile, ...prev]
      );
      if (updates.displayName) {
        setCurrentPrivateUser((prev) => (prev ? { ...prev, displayName: updates.displayName! } : prev));
        setAllUsers((prev) =>
          prev.map((u) => (u.uid === uid ? { ...u, displayName: updates.displayName! } : u))
        );
      }
      writeAuthProfileCache(uid, nextProfile, isAdmin);

      const existingArtist = artistProfiles.find((ap) => ap.uid === uid);
      if (existingArtist || nextProfile.role !== 'listener') {
        const updatedArtist: ArtistProfile = {
          ...(existingArtist || {
            uid,
            artistName: nextProfile.displayName,
            genre: nextProfile.genre || 'Music',
            country: nextProfile.country || 'Zambia',
            city: nextProfile.city || 'Lusaka',
            bio: nextProfile.bio || '',
            avatarUrl: nextProfile.avatarUrl || '',
            verified: Boolean(nextProfile.verified),
            followersCount: nextProfile.followersCount || 0,
            followingCount: nextProfile.followingCount || 0,
          }),
          ...(updates.displayName ? { artistName: updates.displayName } : {}),
          ...(updates.genre !== undefined ? { genre: updates.genre } : {}),
          ...(updates.country !== undefined ? { country: updates.country } : {}),
          ...(updates.city !== undefined ? { city: updates.city } : {}),
          ...(updates.bio !== undefined ? { bio: updates.bio } : {}),
          ...(updates.avatarUrl !== undefined ? { avatarUrl: updates.avatarUrl } : {}),
        };
        setArtistProfiles((prev) =>
          prev.some((a) => a.uid === uid)
            ? prev.map((a) => (a.uid === uid ? updatedArtist : a))
            : [updatedArtist, ...prev]
        );
        await syncOwnItemToSupabase('artist_profiles', {
          ...(updatedArtist as unknown as Record<string, unknown>),
          id: uid,
          uid,
          updatedAt: nowIso,
        });
      }

      void recordActivityLog({
        actionType: nextProfile.role !== 'listener' ? 'artist_profile_updated' : 'profile_updated',
        affectedRecordId: uid,
        targetType: 'profile',
        previousValues: prevSnapshot,
        newValues: updates,
        details: `Updated profile details for ${nextProfile.displayName}`,
      });
      return;
    }

    try {
      const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
      const fields: Array<keyof typeof updates> = [
        'displayName',
        'username',
        'bio',
        'location',
        'country',
        'city',
        'genre',
        'avatarUrl',
        'coverUrl',
        'contactEmail',
        'contactPhone',
        'socialLinks',
      ];
      fields.forEach((f) => {
        if (updates[f] !== undefined) {
          sanitized[f] = updates[f];
        }
      });

      await setDoc(doc(db, 'publicProfiles', uid), sanitized, { merge: true });
      if (updates.displayName) {
        await setDoc(
          doc(db, 'users', uid),
          {
            displayName: updates.displayName,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      const nextProfile: PublicProfile = {
        ...(currentProfile || {
          uid,
          displayName: updates.displayName || firebaseUser.displayName || 'Zedvevo Member',
          role: currentPrivateUser?.role || 'listener',
          verified: false,
          followersCount: 0,
          followingCount: 0,
        }),
        ...updates,
        uid,
      };
      setCurrentProfile(nextProfile);
      setProfiles((prev) =>
        prev.some((p) => p.uid === uid)
          ? prev.map((p) => (p.uid === uid ? nextProfile : p))
          : [nextProfile, ...prev]
      );
      if (updates.displayName) {
        setCurrentPrivateUser((prev) => (prev ? { ...prev, displayName: updates.displayName! } : prev));
        setAllUsers((prev) =>
          prev.map((u) => (u.uid === uid ? { ...u, displayName: updates.displayName! } : u))
        );
      }
      writeAuthProfileCache(uid, nextProfile, isAdmin);

      if (artistProfiles.some((ap) => ap.uid === uid)) {
        const artistPatch = cleanObject({
          artistName: updates.displayName,
          genre: updates.genre,
          country: updates.country,
          city: updates.city,
          bio: updates.bio,
          avatarUrl: updates.avatarUrl,
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'artist_profiles', uid), artistPatch, { merge: true }).catch(() => {});
        const existingArtist = artistProfiles.find((ap) => ap.uid === uid);
        if (existingArtist) {
          const updatedArtist: ArtistProfile = {
            ...existingArtist,
            ...(updates.displayName ? { artistName: updates.displayName } : {}),
            ...(updates.genre !== undefined ? { genre: updates.genre } : {}),
            ...(updates.country !== undefined ? { country: updates.country } : {}),
            ...(updates.city !== undefined ? { city: updates.city } : {}),
            ...(updates.bio !== undefined ? { bio: updates.bio } : {}),
            ...(updates.avatarUrl !== undefined ? { avatarUrl: updates.avatarUrl } : {}),
          };
          setArtistProfiles((prev) => prev.map((a) => (a.uid === uid ? updatedArtist : a)));
        }
        void syncOwnItemToSupabase('artist_profiles', {
          ...(existingArtist ? (existingArtist as unknown as Record<string, unknown>) : {}),
          ...cleanObject({
            id: uid,
            uid,
            artistName: updates.displayName,
            genre: updates.genre,
            country: updates.country,
            city: updates.city,
            bio: updates.bio,
            avatarUrl: updates.avatarUrl,
            updatedAt: new Date().toISOString(),
          }),
        });
      }
      void syncOwnItemToSupabase('public_profiles', {
        ...(nextProfile as unknown as Record<string, unknown>),
        id: uid,
        uid,
        updatedAt: new Date().toISOString(),
      });

      void recordActivityLog({
        actionType: nextProfile.role !== 'listener' ? 'artist_profile_updated' : 'profile_updated',
        affectedRecordId: uid,
        targetType: 'profile',
        previousValues: prevSnapshot,
        newValues: updates,
        details: `Updated profile details for ${nextProfile.displayName}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
    }
  };

  const changeUserEmailSecurely = async (newEmail: string, currentPassword?: string): Promise<string> => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in first to update your email address.');
    const trimmed = newEmail.trim();
    if (!trimmed || !trimmed.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    if (trimmed.toLowerCase() === (user.email || '').toLowerCase()) {
      throw new Error('New email must be different from your current account email.');
    }
    const usesPassword = user.providerData.some((p) => p.providerId === 'password');
    if (usesPassword && user.email && currentPassword) {
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, cred);
    } else if (usesPassword && !currentPassword) {
      throw new Error('Enter your current password to verify email changes.');
    } else {
      throw new Error('Set an email password using Send Password Reset Email first, then sign in with email and password to change your email.');
    }
    await verifyBeforeUpdateEmail(user, trimmed);
    return `Verification link sent to ${trimmed}. Your account email will update automatically once verified.`;
  };

  const attachMediaSession = (track: MusicTrack) => {
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artistName,
          album: track.podcastTitle || track.album || 'Zedvevo',
          artwork: track.coverUrl ? [{ src: track.coverUrl, sizes: '512x512', type: 'image/jpeg' }] : [],
        });
        navigator.mediaSession.setActionHandler('play', () => {
          audioRef.current?.play().catch(() => {});
          setIsPlaying(true);
        });
        navigator.mediaSession.setActionHandler('pause', () => {
          audioRef.current?.pause();
          setIsPlaying(false);
        });
        navigator.mediaSession.setActionHandler('previoustrack', () => previousTrack());
        navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack());
        navigator.mediaSession.setActionHandler('seekbackward', (details) => {
          skipSeconds(-(details.seekOffset || 15));
        });
        navigator.mediaSession.setActionHandler('seekforward', (details) => {
          skipSeconds(details.seekOffset || 15);
        });
      } catch {
        // Ignore unsupported media session handlers
      }
    }
  };

  // Unified Player Actions
  const clearPlaybackError = () => setPlaybackError(null);

  const pauseAudioPlayback = () => {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  };

  const closePlayer = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    playbackPhaseRef.current = 'idle';
    setPlaybackPhase('idle');
    setActiveJingleTitle('');
    pendingSongCandidatesRef.current = [];
    setPlayerMode('hidden');
  };

  const playTrack = (track: MusicTrack, queueList?: MusicTrack[]) => {
    // Pause any active video player so audio and video never play simultaneously
    window.dispatchEvent(new CustomEvent('zedvevo:pause-video'));

    const normalized: MusicTrack = { ...track, mediaKind: track.mediaKind || 'track' };
    setCurrentTrack(normalized);
    currentTrackRef.current = normalized;
    if (queueList && queueList.length > 0) {
      setQueue(queueList);
    } else if (queue.length === 0) {
      setQueue(tracks.length > 0 ? tracks : [normalized]);
    }
    setPlayerMode('expanded');
    setPlaybackError(null);

    const songCandidates = buildAudioCandidates(normalized);
    const assignedJingle = resolveAssignedJingleForTrack(normalized);
    playbackAttemptIdRef.current += 1;
    const attemptId = playbackAttemptIdRef.current;

    if (songCandidates.length === 0) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
      }
      setIsPlaying(false);
      playbackPhaseRef.current = 'idle';
      setPlaybackPhase('idle');
      setDuration(0);
      setCurrentTime(0);
      setPlaybackError(`Audio source unavailable for "${normalized.title}".`);
      return;
    }

    setIsPlaying(true);

    if (audioRef.current) {
      if (assignedJingle && assignedJingle.url && jingleSettingsRef.current.position !== 'end') {
        jinglePlayedSessionKeyRef.current = `${normalized.id}:${attemptId}`;
        playbackPhaseRef.current = 'jingle';
        setPlaybackPhase('jingle');
        setActiveJingleTitle(assignedJingle.title);
        pendingSongCandidatesRef.current = songCandidates;
        playbackCandidatesRef.current = [assignedJingle.url];
        playbackCandidateIdxRef.current = 0;
        audioRef.current.dataset.attemptId = String(attemptId);
        audioRef.current.src = assignedJingle.url;
      } else {
        playbackPhaseRef.current = 'song';
        setPlaybackPhase('song');
        setActiveJingleTitle('');
        pendingSongCandidatesRef.current = [];
        playbackCandidatesRef.current = songCandidates;
        playbackCandidateIdxRef.current = 0;
        audioRef.current.dataset.attemptId = String(attemptId);
        audioRef.current.src = songCandidates[0];
      }
      audioRef.current.load();
      audioRef.current.volume = volume;
      audioRef.current.playbackRate = playbackRate;
      setCurrentTime(0);
      audioRef.current.play().catch((err) => {
        handleAudioFailure(err, attemptId);
      });
    }

    attachMediaSession(normalized);

    if (normalized.mediaKind !== 'podcast_episode') {
      setRecentTrackIds((prev) => {
        const updated = [normalized.id, ...prev.filter((id) => id !== normalized.id)].slice(0, 30);
        try {
          localStorage.setItem('zedvevo_recent_tracks', JSON.stringify(updated));
        } catch {
          // Ignore storage error
        }
        return updated;
      });

      const activeUid = auth.currentUser?.uid || 'guest';
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const histId = `hist_${activeUid}_${normalized.id}`.slice(0, 128);
      const histEntry: StreamingHistoryEntry = {
        id: histId,
        userId: activeUid,
        trackId: normalized.id,
        mediaKind: 'track',
        title: normalized.title,
        artistName: normalized.artistName,
        coverUrl: normalized.coverUrl,
        playedAt: nowIso,
      };
      setStreamingHistory((prev) => {
        const next = [histEntry, ...prev.filter((h) => h.trackId !== normalized.id)].slice(0, 100);
        writeLocalStreamingHistory(activeUid, next);
        return next;
      });

      const cooldownMs = 20 * 60 * 1000;
      const lastCounted = playedTrackCooldownRef.current[normalized.id] || 0;
      if (now - lastCounted > cooldownMs) {
        playedTrackCooldownRef.current[normalized.id] = now;
        try {
          localStorage.setItem('zedvevo_play_cooldown', JSON.stringify(playedTrackCooldownRef.current));
        } catch {
          // Ignore storage quota error
        }
        const nextPlays = Math.max(0, Number(normalized.plays || 0)) + 1;
        setRawPublicTracks((prev) =>
          prev.map((t) => (t.id === normalized.id ? { ...t, plays: Math.max(Number(t.plays || 0) + 1, nextPlays) } : t))
        );
        setAllTracksAdmin((prev) =>
          prev.map((t) => (t.id === normalized.id ? { ...t, plays: Math.max(Number(t.plays || 0) + 1, nextPlays) } : t))
        );
        setMyTracks((prev) =>
          prev.map((t) => (t.id === normalized.id ? { ...t, plays: Math.max(Number(t.plays || 0) + 1, nextPlays) } : t))
        );
        setCurrentTrack((prev) =>
          prev && prev.id === normalized.id ? { ...prev, plays: Math.max(Number(prev.plays || 0) + 1, nextPlays) } : prev
        );
        void sendEngagementMetric({
          targetType: 'song',
          targetId: normalized.id,
          action: 'play',
          baseCount: Number(normalized.plays || 0),
        });
        if (auth.currentUser) {
          void recordActivityLog({
            actionType: 'play_recorded',
            affectedRecordId: normalized.id,
            targetType: 'song',
            newValues: { title: normalized.title, plays: nextPlays },
          });
          if (!FIRESTORE_CATALOG_DISCONNECTED) {
            updateDoc(doc(db, 'musicTracks', normalized.id), {
              plays: increment(1),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
      }

      if (auth.currentUser && !FIRESTORE_CATALOG_DISCONNECTED) {
        setDoc(doc(db, 'streamingHistory', histId), {
          id: histId,
          userId: auth.currentUser.uid,
          trackId: normalized.id,
          mediaKind: 'track',
          title: normalized.title,
          artistName: normalized.artistName,
          coverUrl: normalized.coverUrl,
          playedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  };

  const episodeToPlayableTrack = (ep: PodcastEpisode): MusicTrack => ({
    id: ep.id,
    title: ep.title,
    artistId: ep.createdBy,
    artistName: ep.hostName,
    album: ep.podcastTitle,
    genre: ep.category,
    duration: ep.duration,
    durationSec: ep.durationSec,
    coverUrl: ep.coverUrl,
    audioUrl: ep.audioUrl,
    description: ep.description,
    releaseDate: ep.scheduledAt || new Date().toISOString().split('T')[0],
    plays: ep.plays,
    likes: ep.likes,
    downloads: 0,
    downloadPermitted: false,
    isPublished: ep.isPublished,
    isPaidPublish: true,
    copyrightConfirmed: true,
    mediaKind: 'podcast_episode',
    podcastId: ep.podcastId,
    podcastTitle: ep.podcastTitle,
  });

  const playPodcastEpisode = (episode: PodcastEpisode, queueEpisodes?: PodcastEpisode[]) => {
    const playable = episodeToPlayableTrack(episode);
    const playableQueue =
      queueEpisodes && queueEpisodes.length > 0
        ? queueEpisodes.map(episodeToPlayableTrack)
        : [playable];
    playTrack(playable, playableQueue);

    setRecentEpisodeIds((prev) => {
      const updated = [episode.id, ...prev.filter((id) => id !== episode.id)].slice(0, 30);
      try {
        localStorage.setItem('zedvevo_recent_episodes', JSON.stringify(updated));
      } catch {
        // Ignore storage error
      }
      return updated;
    });

    if (auth.currentUser && !FIRESTORE_CATALOG_DISCONNECTED) {
      updateDoc(doc(db, 'podcast_episodes', episode.id), {
        plays: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      updateDoc(doc(db, 'podcasts', episode.podcastId), {
        plays: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      const histId = `hist_ep_${auth.currentUser.uid}_${episode.id}`.slice(0, 128);
      setDoc(doc(db, 'streamingHistory', histId), {
        id: histId,
        userId: auth.currentUser.uid,
        trackId: episode.id,
        mediaKind: 'podcast_episode',
        title: episode.title,
        artistName: episode.hostName,
        coverUrl: episode.coverUrl,
        playedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const togglePlay = () => {
    if (!currentTrack && tracks.length > 0) {
      playTrack(tracks[0], tracks);
      return;
    }
    if (!audioRef.current || !currentTrack) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      if (!audioRef.current.getAttribute('src') || audioRef.current.error || playbackError) {
        playTrack(currentTrack, queue.length > 0 ? queue : undefined);
        return;
      }
      setPlaybackError(null);
      setIsPlaying(true);
      const resumeAttempt = Number(audioRef.current.dataset.attemptId || '0') || playbackAttemptIdRef.current;
      audioRef.current.play().catch((err) => handleAudioFailure(err, resumeAttempt));
    }
  };

  const nextTrack = () => {
    const activeQueue = queueRef.current.length > 0 ? queueRef.current : tracks;
    const curr = currentTrackRef.current;
    if (!curr || activeQueue.length === 0) return;
    const idx = activeQueue.findIndex((t) => t.id === curr.id);
    const nextIdx =
      shuffleRef.current && activeQueue.length > 1
        ? Math.floor(Math.random() * activeQueue.length)
        : (idx + 1) % activeQueue.length;
    const target = activeQueue[nextIdx];
    if (target.mediaKind === 'podcast_episode') {
      const ep = podcastEpisodes.find((e) => e.id === target.id) || rawPodcastEpisodes.find((e) => e.id === target.id);
      if (ep) {
        playPodcastEpisode(ep);
        return;
      }
    }
    playTrack(target, activeQueue);
  };

  const previousTrack = () => {
    const activeQueue = queueRef.current.length > 0 ? queueRef.current : tracks;
    const curr = currentTrackRef.current;
    if (!curr || activeQueue.length === 0) return;
    const idx = activeQueue.findIndex((t) => t.id === curr.id);
    const prevIdx = (idx - 1 + activeQueue.length) % activeQueue.length;
    const target = activeQueue[prevIdx];
    if (target.mediaKind === 'podcast_episode') {
      const ep = podcastEpisodes.find((e) => e.id === target.id) || rawPodcastEpisodes.find((e) => e.id === target.id);
      if (ep) {
        playPodcastEpisode(ep);
        return;
      }
    }
    playTrack(target, activeQueue);
  };

  const seekTo = (time: number) => {
    const clamped = Math.max(0, Math.min(duration || time, time));
    setCurrentTime(clamped);
    if (audioRef.current) {
      audioRef.current.currentTime = clamped;
    }
  };

  const skipSeconds = (delta: number) => {
    if (!audioRef.current) return;
    const maxDur = audioRef.current.duration || duration || 0;
    const nextTime = Math.max(0, Math.min(maxDur, audioRef.current.currentTime + delta));
    audioRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const setVolumeLevel = (vol: number) => {
    setVolume(vol);
    if (audioRef.current) audioRef.current.volume = vol;
  };

  const setPlaybackRateLevel = (rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) audioRef.current.playbackRate = rate;
  };

  const toggleShuffle = () => setShuffle((s) => !s);
  const toggleRepeat = () => setRepeat((r) => !r);

  const addToQueue = (track: MusicTrack) => {
    setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
  };

  const removeFromQueue = (trackId: string) => {
    setQueue((prev) => prev.filter((t) => t.id !== trackId));
  };

  const clearQueue = () => {
    setQueue(currentTrack ? [currentTrack] : []);
  };

  const assignJingleForUpload = (): JingleItem | null => {
    if (jingleSettings.enabled === false) return null;
    const activePool = (jingleSettings.jingles || []).filter((j) => j.active && j.url?.trim());
    if (activePool.length > 0) {
      if (jingleSettings.rotationMode === 'fixed' && jingleSettings.activeJingleId) {
        const fixed = activePool.find((j) => j.id === jingleSettings.activeJingleId);
        if (fixed) return fixed;
      }
      return activePool[Math.floor(Math.random() * activePool.length)];
    }
    if (jingleSettings.jingleUrl?.trim()) {
      return {
        id: jingleSettings.activeJingleId || 'jingle_primary',
        title: jingleSettings.jingleName || 'Zedvevo Official Jingle',
        url: jingleSettings.jingleUrl.trim(),
        active: true,
      };
    }
    return null;
  };

  // Media Uploads & Processing
  const uploadTrackRecord = async (data: {
    title: string;
    artistName?: string;
    genre: string;
    featuring?: string;
    producer?: string;
    album?: string;
    albumId?: string;
    duration: string;
    durationSec: number;
    coverUrl: string;
    originalCoverUrl?: string;
    ogImageUrl?: string;
    mobileThumbnailUrl?: string;
    thumbnailVariants?: ThumbnailVariants;
    imageAlt?: string;
    seoTitle?: string;
    seoDescription?: string;
    publicUrl?: string;
    audioUrl: string;
    originalAudioUrl?: string;
    brandedAudioUrl?: string;
    jingleApplied?: boolean;
    jingleStatus?: 'completed' | 'pending_jingle' | 'none';
    jingleId?: string;
    jingleUrl?: string;
    jingleTitle?: string;
    audioHash?: string;
    downloadPermitted?: boolean;
    lyrics?: string;
    description?: string;
    isPublished: boolean;
    uploadAuthToken?: string;
    paymentReference?: string;
  }) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required to upload music.');
    const validatedCover = (data.coverUrl || '').trim();
    if (!validatedCover || validatedCover.includes('zedvevo-logo.svg') || validatedCover.includes('zedvevo-og.png')) {
      throw new Error('Song cover artwork is required. Please upload a valid cover image before publishing.');
    }
    const id = makeId('track');
    const slug = makeContentSlug(data.title, id);
    const releaseDate = new Date().toISOString().split('T')[0];
    const resolvedArtistName = (data.artistName || '').trim().slice(0, 120) || currentProfile.displayName;
    const autoAssigned = !data.jingleUrl ? assignJingleForUpload() : null;
    const resolvedJingleId = data.jingleId || autoAssigned?.id;
    const resolvedJingleUrl = data.jingleUrl || autoAssigned?.url;
    const resolvedJingleTitle = data.jingleTitle || autoAssigned?.title;

    const metaFields = buildSongMetadataFields({
      id,
      slug,
      title: data.title,
      artistName: resolvedArtistName,
      genre: data.genre,
      description: data.description,
      coverUrl: data.coverUrl,
      ogImageUrl: data.ogImageUrl,
      mobileThumbnailUrl: data.mobileThumbnailUrl,
      thumbnailVariants: data.thumbnailVariants,
    });
    const corePayload = cleanObject({
      id,
      slug,
      title: data.title.trim(),
      artistId: firebaseUser.uid,
      artistName: resolvedArtistName,
      featuring: data.featuring?.trim(),
      producer: data.producer?.trim(),
      album: data.album?.trim(),
      albumId: data.albumId?.trim(),
      genre: data.genre.trim(),
      duration: data.duration,
      durationSec: data.durationSec,
      coverUrl: validatedCover,
      originalCoverUrl: (data.originalCoverUrl || validatedCover).trim(),
      audioUrl: data.audioUrl,
      originalAudioUrl: data.originalAudioUrl || data.audioUrl,
      brandedAudioUrl: data.brandedAudioUrl,
      jingleApplied: data.jingleApplied ?? Boolean(resolvedJingleUrl),
      jingleStatus: data.jingleStatus || (resolvedJingleUrl ? 'completed' : 'none'),
      downloadPermitted: data.downloadPermitted ?? (adminSettings.defaultDownloadsEnabled !== false),
      lyrics: data.lyrics?.trim(),
      description: data.description?.trim() || metaFields.seoDescription,
      releaseDate,
      plays: 0,
      likes: 0,
      downloads: 0,
      isPublished: data.isPublished,
      isPaidPublish: Boolean(data.paymentReference || currentPrivateUser?.isSubscribed),
      paymentReference: data.paymentReference,
      copyrightConfirmed: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const fullPayload = cleanObject({
      ...corePayload,
      ogImageUrl: data.ogImageUrl || metaFields.ogImageUrl,
      mobileThumbnailUrl: data.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
      thumbnailVariants: data.thumbnailVariants || metaFields.thumbnailVariants,
      imageAlt: data.imageAlt || metaFields.imageAlt,
      seoTitle: data.seoTitle || metaFields.seoTitle,
      seoDescription: data.seoDescription || metaFields.seoDescription,
      publicUrl: data.publicUrl || metaFields.publicUrl,
      jingleId: resolvedJingleId,
      jingleUrl: resolvedJingleUrl,
      jingleTitle: resolvedJingleTitle,
      audioHash: data.audioHash,
      mediaType: 'song',
    });

    const nowIso = new Date().toISOString();
    const localTrackRecord = {
      ...fullPayload,
      createdAt: nowIso,
      updatedAt: nowIso,
    } as unknown as MusicTrack;

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const syncRes = await syncOwnItemToSupabase(
        'music_tracks',
        {
          ...fullPayload,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        { uploadAuthToken: data.uploadAuthToken, forceServerGate: true }
      );
      if (!syncRes.ok) {
        throw new Error(syncRes.error || 'Could not save track to Supabase.');
      }
    } else {
      try {
        try {
          await setDoc(doc(db, 'musicTracks', id), fullPayload);
        } catch (firstErr) {
          if (!isPermissionDeniedFirestoreError(firstErr)) throw firstErr;
          await setDoc(doc(db, 'musicTracks', id), corePayload);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `musicTracks/${id}`);
      }
      void syncOwnItemToSupabase(
        'music_tracks',
        {
          ...fullPayload,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        { uploadAuthToken: data.uploadAuthToken, forceServerGate: true }
      );
    }

    setMyTracks((prev) => [localTrackRecord, ...prev.filter((t) => t.id !== id)]);
    setAllTracksAdmin((prev) => [localTrackRecord, ...prev.filter((t) => t.id !== id)]);
    if (data.isPublished) {
      setRawPublicTracks((prev) => [localTrackRecord, ...prev.filter((t) => t.id !== id)]);
      void triggerPushEventApi({
        category: 'song',
        title: `New Song: ${data.title.trim()}`,
        body: `${resolvedArtistName} just dropped a new track on Zedvevo. Tap to stream!`,
        url: `/song/${slug || id}`,
        image: /^https:\/\//i.test(validatedCover || '') ? validatedCover : undefined,
      });
    }
    void registerShareMetadata({
      type: 'song',
      id,
      slug,
      title: `${data.title.trim()} — ${currentProfile.displayName}`,
      description: data.description?.trim() || metaFields.seoDescription,
      imageUrl: data.ogImageUrl || metaFields.ogImageUrl,
      ogImageUrl: data.ogImageUrl || metaFields.ogImageUrl,
      mobileThumbnailUrl: data.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
      imageAlt: data.imageAlt || metaFields.imageAlt,
      seoTitle: data.seoTitle || metaFields.seoTitle,
      seoDescription: data.seoDescription || metaFields.seoDescription,
      duration: data.duration,
      genre: data.genre.trim(),
      releaseDate,
      authorName: currentProfile.displayName,
      isPublished: data.isPublished,
      originalAudioUrl: data.originalAudioUrl || data.audioUrl,
      brandedAudioUrl: data.brandedAudioUrl,
      jingleId: resolvedJingleId,
      jingleUrl: resolvedJingleUrl,
      jingleTitle: resolvedJingleTitle,
      audioHash: data.audioHash,
    });
    if (data.isPublished) {
      const rawImg = data.ogImageUrl || metaFields.ogImageUrl || data.coverUrl || '';
      const absImg = rawImg
        ? rawImg.startsWith('http')
          ? rawImg
          : `${window.location.origin}${rawImg.startsWith('/') ? '' : '/'}${rawImg}`
        : undefined;
      void triggerMetaAutoPublish({
        mediaId: id,
        mediaType: 'song',
        title: data.title.trim(),
        artistName: currentProfile.displayName,
        linkUrl: buildPublicShareUrl('song', slug),
        imageUrl: absImg,
      });
    }

    const jobId = makeId('job');
    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      setDoc(
        doc(db, 'audioProcessingJobs', jobId),
        cleanObject({
          id: jobId,
          trackId: id,
          trackTitle: data.title.trim(),
          artistId: firebaseUser.uid,
          artistName: currentProfile.displayName,
          originalAudioUrl: data.originalAudioUrl || data.audioUrl,
          brandedAudioUrl: data.brandedAudioUrl,
          jingleUrl: resolvedJingleUrl || jingleSettings.jingleUrl,
          status: data.jingleStatus === 'completed' || resolvedJingleUrl ? 'completed' : 'pending_jingle',
          message:
            resolvedJingleTitle
              ? `Assigned official Zedvevo jingle: ${resolvedJingleTitle}.`
              : 'Track published cleanly.',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      ).catch(() => {});
    }

    if (data.albumId) {
      const targetAlbum = [...rawPublicAlbums, ...myAlbums].find((a) => a.id === data.albumId);
      setRawPublicAlbums((prev) =>
        prev.map((a) =>
          a.id === data.albumId && !a.trackIds.includes(id)
            ? { ...a, trackIds: [...a.trackIds, id] }
            : a
        )
      );
      setMyAlbums((prev) =>
        prev.map((a) =>
          a.id === data.albumId && !a.trackIds.includes(id)
            ? { ...a, trackIds: [...a.trackIds, id] }
            : a
        )
      );
      if (FIRESTORE_CATALOG_DISCONNECTED) {
        if (targetAlbum && !targetAlbum.trackIds.includes(id)) {
          void syncOwnItemToSupabase('albums', {
            ...(targetAlbum as unknown as Record<string, unknown>),
            id: targetAlbum.id,
            trackIds: [...targetAlbum.trackIds, id],
            updatedAt: nowIso,
          });
        }
      } else {
        getDoc(doc(db, 'albums', data.albumId))
          .then((albumSnap) => {
            if (albumSnap.exists()) {
              const existingTrackIds = (albumSnap.data() as AlbumItem).trackIds || [];
              if (!existingTrackIds.includes(id)) {
                return updateDoc(doc(db, 'albums', data.albumId!), {
                  trackIds: [...existingTrackIds, id],
                  updatedAt: serverTimestamp(),
                });
              }
            }
            return undefined;
          })
          .catch(() => {});
      }
    }

    const notifId = makeId('notif');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setNotifications((prev) => [
        {
          id: notifId,
          userId: firebaseUser.uid,
          title: data.isPublished ? 'Song Published' : 'Song Saved as Draft',
          message: `"${data.title.trim()}" uploaded${resolvedJingleUrl ? ' with automatic Zedvevo audio jingle.' : '.'}`,
          type: 'release',
          read: false,
          createdAt: nowIso,
        },
        ...prev,
      ]);
    } else {
      setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: firebaseUser.uid,
        title: data.isPublished ? 'Song Published' : 'Song Saved as Draft',
        message: `"${data.title.trim()}" uploaded${resolvedJingleUrl ? ' with automatic Zedvevo audio jingle.' : '.'}`,
        type: 'release',
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }
    void recordActivityLog({
      actionType: 'song_uploaded',
      affectedRecordId: id,
      targetType: 'song',
      newValues: { title: data.title.trim(), isPublished: data.isPublished },
    });
    return id;
  };

  const deleteTrack = async (trackId: string) => {
    if (!firebaseUser) throw new Error('Sign in required.');
    const target = [...myTracks, ...allTracksAdmin, ...tracks].find((t) => t.id === trackId);
    if (target && target.artistId !== firebaseUser.uid && !isAdmin) {
      throw new Error('You do not have permission to delete this track.');
    }
    if (isAdmin) {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch(`/api/admin/songs/${encodeURIComponent(trackId)}`, {
        method: 'DELETE',
        headers,
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to permanently delete track from database.');
      }
    } else {
      const delRes = await mirrorDeleteToSupabase('music_tracks', trackId);
      if (FIRESTORE_CATALOG_DISCONNECTED && !delRes.ok) {
        throw new Error(delRes.error || 'Failed to permanently delete track from Supabase.');
      }
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        try {
          await deleteDoc(doc(db, 'musicTracks', trackId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `musicTracks/${trackId}`);
        }
      } else {
        const nowIso = new Date().toISOString();
        [...rawPublicAlbums, ...myAlbums]
          .filter((a) => a.artistId === firebaseUser.uid && a.trackIds?.includes(trackId))
          .forEach((a) => {
            void syncOwnItemToSupabase('albums', {
              ...(a as unknown as Record<string, unknown>),
              id: a.id,
              trackIds: a.trackIds.filter((tid) => tid !== trackId),
              updatedAt: nowIso,
            });
          });
        [...rawPublicPlaylists, ...myPlaylists]
          .filter((p) => p.ownerId === firebaseUser.uid && p.trackIds?.includes(trackId))
          .forEach((p) => {
            void syncOwnItemToSupabase('playlists', {
              ...(p as unknown as Record<string, unknown>),
              id: p.id,
              trackIds: p.trackIds.filter((tid) => tid !== trackId),
              updatedAt: nowIso,
            });
          });
      }
      await recordActivityLog({
        actionType: 'song_deleted',
        affectedRecordId: trackId,
        targetType: 'song',
        previousValues: target ? { title: target.title, artistName: target.artistName } : undefined,
        details: `Deleted track "${target?.title || trackId}"`,
      });
    }
    setRawPublicTracks((prev) => prev.filter((t) => t.id !== trackId));
    setMyTracks((prev) => prev.filter((t) => t.id !== trackId));
    setAllTracksAdmin((prev) => prev.filter((t) => t.id !== trackId));
    setRawPublicAlbums((prev) => prev.map((a) => (a.trackIds?.includes(trackId) ? { ...a, trackIds: a.trackIds.filter((tid) => tid !== trackId) } : a)));
    setMyAlbums((prev) => prev.map((a) => (a.trackIds?.includes(trackId) ? { ...a, trackIds: a.trackIds.filter((tid) => tid !== trackId) } : a)));
    setRawPublicPlaylists((prev) => prev.map((p) => (p.trackIds?.includes(trackId) ? { ...p, trackIds: p.trackIds.filter((tid) => tid !== trackId) } : p)));
    setMyPlaylists((prev) => prev.map((p) => (p.trackIds?.includes(trackId) ? { ...p, trackIds: p.trackIds.filter((tid) => tid !== trackId) } : p)));
    setWeeklyTopSongsStored((prev) => prev.filter((w) => w.trackId !== trackId));
    if (currentTrackRef.current?.id === trackId) {
      closePlayer();
      setCurrentTrack(null);
    }
    setQueue((prev) => prev.filter((t) => t.id !== trackId));
  };

  const updateTrackDetails = async (
    trackId: string,
    updates: Partial<
      Pick<
        MusicTrack,
        | 'title'
        | 'artistId'
        | 'artistName'
        | 'featuring'
        | 'producer'
        | 'album'
        | 'albumId'
        | 'genre'
        | 'coverUrl'
        | 'originalCoverUrl'
        | 'audioUrl'
        | 'originalAudioUrl'
        | 'brandedAudioUrl'
        | 'ogImageUrl'
        | 'mobileThumbnailUrl'
        | 'thumbnailVariants'
        | 'imageAlt'
        | 'seoTitle'
        | 'seoDescription'
        | 'publicUrl'
        | 'lyrics'
        | 'description'
        | 'downloadPermitted'
        | 'isPublished'
      >
    >
  ) => {
    const existingTrack = [...allTracksAdmin, ...myTracks, ...tracks].find((t) => t.id === trackId);
    const nextTitle = (updates.title ?? existingTrack?.title ?? 'Zedvevo Track').trim();
    // Only administrators are permitted to change a song's artist name or artist ID
    const allowedArtistName =
      isAdmin && typeof updates.artistName === 'string' && updates.artistName.trim()
        ? updates.artistName.trim()
        : undefined;
    const allowedArtistId =
      isAdmin && typeof updates.artistId === 'string' && updates.artistId.trim()
        ? updates.artistId.trim()
        : undefined;
    const nextArtist = allowedArtistName || existingTrack?.artistName || currentProfile?.displayName || 'Zedvevo Artist';
    const nextGenre = (updates.genre ?? existingTrack?.genre ?? 'Music').trim();
    const nextCover = (updates.coverUrl ?? existingTrack?.coverUrl ?? '').trim();
    const nextDesc = (updates.description ?? existingTrack?.description ?? '').trim();
    const slug = existingTrack?.slug || makeContentSlug(nextTitle, trackId);
    const metaFields = buildSongMetadataFields({
      id: trackId,
      slug,
      title: nextTitle,
      artistName: nextArtist,
      genre: nextGenre,
      description: nextDesc,
      coverUrl: nextCover,
      ogImageUrl: updates.ogImageUrl,
      mobileThumbnailUrl: updates.mobileThumbnailUrl,
      thumbnailVariants: updates.thumbnailVariants,
    });

    const coreUpdates = cleanObject({
      title: updates.title,
      ...(allowedArtistName ? { artistName: allowedArtistName } : {}),
      ...(allowedArtistId ? { artistId: allowedArtistId } : {}),
      featuring: updates.featuring,
      producer: updates.producer,
      album: updates.album,
      albumId: updates.albumId,
      genre: updates.genre,
      coverUrl: updates.coverUrl,
      originalCoverUrl: updates.originalCoverUrl,
      audioUrl: updates.audioUrl,
      originalAudioUrl: updates.originalAudioUrl,
      brandedAudioUrl: updates.brandedAudioUrl,
      lyrics: updates.lyrics,
      description: updates.description,
      downloadPermitted: updates.downloadPermitted,
      isPublished: updates.isPublished,
      slug,
      updatedAt: serverTimestamp(),
    });
    const fullUpdates = cleanObject({
      ...coreUpdates,
      ogImageUrl: updates.ogImageUrl || metaFields.ogImageUrl,
      mobileThumbnailUrl: updates.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
      thumbnailVariants: updates.thumbnailVariants || metaFields.thumbnailVariants,
      imageAlt: updates.imageAlt || metaFields.imageAlt,
      seoTitle: updates.seoTitle || metaFields.seoTitle,
      seoDescription: updates.seoDescription || metaFields.seoDescription,
      publicUrl: updates.publicUrl || metaFields.publicUrl,
      mediaType: 'song',
    });

    try {
      const nowIso = new Date().toISOString();
      if (existingTrack) {
        const mergedTrack: MusicTrack = {
          ...existingTrack,
          ...(cleanObject({
            title: updates.title,
            ...(allowedArtistName ? { artistName: allowedArtistName } : {}),
            ...(allowedArtistId ? { artistId: allowedArtistId } : {}),
            featuring: updates.featuring,
            producer: updates.producer,
            album: updates.album,
            albumId: updates.albumId,
            genre: updates.genre,
            coverUrl: updates.coverUrl,
            originalCoverUrl: updates.originalCoverUrl,
            audioUrl: updates.audioUrl,
            originalAudioUrl: updates.originalAudioUrl,
            brandedAudioUrl: updates.brandedAudioUrl,
            lyrics: updates.lyrics,
            description: updates.description,
            downloadPermitted: updates.downloadPermitted,
            isPublished: updates.isPublished,
            slug,
            ogImageUrl: updates.ogImageUrl || metaFields.ogImageUrl,
            mobileThumbnailUrl: updates.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
            thumbnailVariants: updates.thumbnailVariants || metaFields.thumbnailVariants,
            imageAlt: updates.imageAlt || metaFields.imageAlt,
            seoTitle: updates.seoTitle || metaFields.seoTitle,
            seoDescription: updates.seoDescription || metaFields.seoDescription,
            publicUrl: updates.publicUrl || metaFields.publicUrl,
          }) as Partial<MusicTrack>),
          updatedAt: nowIso as unknown as MusicTrack['updatedAt'],
        };
        setRawPublicTracks((prev) => prev.map((t) => (t.id === trackId ? mergedTrack : t)));
        setAllTracksAdmin((prev) => prev.map((t) => (t.id === trackId ? mergedTrack : t)));
        setMyTracks((prev) => prev.map((t) => (t.id === trackId ? mergedTrack : t)));
        if (FIRESTORE_CATALOG_DISCONNECTED) {
          const res = await pushCollectionsToSupabase({
            music_tracks: [{ ...(mergedTrack as unknown as Record<string, unknown>), id: trackId }],
          });
          if (!res.ok) {
            throw new Error(res.error || 'Could not save track changes to Supabase.');
          }
        } else {
          try {
            await updateDoc(doc(db, 'musicTracks', trackId), fullUpdates);
          } catch (firstErr) {
            if (!isPermissionDeniedFirestoreError(firstErr)) throw firstErr;
            await updateDoc(doc(db, 'musicTracks', trackId), coreUpdates);
          }
        }
      } else if (FIRESTORE_CATALOG_DISCONNECTED) {
        throw new Error('Track not found.');
      } else {
        try {
          await updateDoc(doc(db, 'musicTracks', trackId), fullUpdates);
        } catch (firstErr) {
          if (!isPermissionDeniedFirestoreError(firstErr)) throw firstErr;
          await updateDoc(doc(db, 'musicTracks', trackId), coreUpdates);
        }
      }
      void registerShareMetadata({
        type: 'song',
        id: trackId,
        slug,
        title: `${nextTitle} — ${nextArtist}`,
        description: nextDesc || metaFields.seoDescription,
        imageUrl: metaFields.ogImageUrl,
        ogImageUrl: metaFields.ogImageUrl,
        mobileThumbnailUrl: metaFields.mobileThumbnailUrl,
        imageAlt: metaFields.imageAlt,
        seoTitle: metaFields.seoTitle,
        seoDescription: metaFields.seoDescription,
        genre: nextGenre,
        duration: existingTrack?.duration,
        releaseDate: existingTrack?.releaseDate,
        plays: existingTrack?.plays,
        likes: existingTrack?.likes,
        authorName: nextArtist,
        isPublished: updates.isPublished ?? existingTrack?.isPublished ?? true,
      });
      await recordActivityLog({
        actionType: updates.coverUrl && updates.coverUrl !== existingTrack?.coverUrl ? 'artwork_updated' : 'song_updated',
        affectedRecordId: trackId,
        targetType: 'song',
        previousValues: existingTrack
          ? { title: existingTrack.title, artistName: existingTrack.artistName, coverUrl: existingTrack.coverUrl }
          : undefined,
        newValues: { title: nextTitle, artistName: nextArtist, coverUrl: nextCover },
      });
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.UPDATE, `musicTracks/${trackId}`);
      } else {
        throw error;
      }
    }
  };

  const createAlbum = async (data: {
    title: string;
    coverUrl: string;
    ogImageUrl?: string;
    mobileThumbnailUrl?: string;
    thumbnailVariants?: ThumbnailVariants;
    imageAlt?: string;
    genre: string;
    releaseDate: string;
    description?: string;
    trackIds?: string[];
    isPublished: boolean;
  }) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required to create an album.');
    const id = makeId('album');
    const derived = deriveVariantsFromManagedUrl(data.coverUrl);
    const corePayload = cleanObject({
      id,
      title: data.title.trim(),
      artistId: firebaseUser.uid,
      artistName: currentProfile.displayName,
      coverUrl: data.coverUrl,
      genre: data.genre.trim(),
      releaseDate: data.releaseDate || new Date().toISOString().split('T')[0],
      description: data.description?.trim(),
      trackIds: data.trackIds || [],
      likes: 0,
      isPublished: data.isPublished,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const fullPayload = cleanObject({
      ...corePayload,
      ogImageUrl: data.ogImageUrl || derived?.og1200,
      mobileThumbnailUrl: data.mobileThumbnailUrl || derived?.mobile480,
      thumbnailVariants: data.thumbnailVariants || derived || undefined,
      imageAlt: data.imageAlt || `${data.title.trim()} by ${currentProfile.displayName} album cover`,
    });
    const nowIso = new Date().toISOString();
    const localAlbum = {
      ...fullPayload,
      createdAt: nowIso,
      updatedAt: nowIso,
    } as unknown as AlbumItem;
    setMyAlbums((prev) => [localAlbum, ...prev.filter((a) => a.id !== id)]);
    if (data.isPublished) {
      setRawPublicAlbums((prev) => [localAlbum, ...prev.filter((a) => a.id !== id)]);
    }
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const syncRes = await syncOwnItemToSupabase('albums', {
        ...fullPayload,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      if (!syncRes.ok) {
        throw new Error(syncRes.error || 'Could not create album in Supabase.');
      }
      return id;
    }
    try {
      try {
        await setDoc(doc(db, 'albums', id), fullPayload);
      } catch (firstErr) {
        if (!isPermissionDeniedFirestoreError(firstErr)) throw firstErr;
        await setDoc(doc(db, 'albums', id), corePayload);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `albums/${id}`);
    }
    void syncOwnItemToSupabase('albums', {
      ...fullPayload,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return id;
  };

  const deleteAlbum = async (albumId: string) => {
    setMyAlbums((prev) => prev.filter((a) => a.id !== albumId));
    setRawPublicAlbums((prev) => prev.filter((a) => a.id !== albumId));
    const delRes = await mirrorDeleteToSupabase('albums', albumId);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      if (!delRes.ok) {
        throw new Error(delRes.error || 'Could not delete album from Supabase.');
      }
      return;
    }
    try {
      await deleteDoc(doc(db, 'albums', albumId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `albums/${albumId}`);
    }
  };

  const createPlaylist = async (data: {
    title: string;
    description?: string;
    coverUrl?: string;
    trackIds?: string[];
    isPublic?: boolean;
  }) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required to create a playlist.');
    const id = makeId('pl');
    const nowIso = new Date().toISOString();
    const record: PlaylistItem = {
      id,
      title: data.title.trim(),
      ownerId: firebaseUser.uid,
      ownerName: currentProfile.displayName,
      coverUrl: data.coverUrl,
      description: data.description?.trim(),
      trackIds: data.trackIds || [],
      isPublic: data.isPublic ?? true,
      isEditorial: false,
      createdAt: nowIso as unknown as PlaylistItem['createdAt'],
      updatedAt: nowIso as unknown as PlaylistItem['updatedAt'],
    };
    setMyPlaylists((prev) => [record, ...prev]);
    if (record.isPublic) setRawPublicPlaylists((prev) => [record, ...prev]);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const syncRes = await syncOwnItemToSupabase('playlists', { ...(record as unknown as Record<string, unknown>), id });
      if (!syncRes.ok) throw new Error(syncRes.error || 'Could not create playlist in Supabase.');
      return id;
    }
    try {
      await setDoc(
        doc(db, 'playlists', id),
        cleanObject({
          ...record,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      void syncOwnItemToSupabase('playlists', { ...(record as unknown as Record<string, unknown>), id });
      return id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `playlists/${id}`);
    }
  };

  const addTrackToPlaylist = async (playlistId: string, trackId: string) => {
    const found = [...myPlaylists, ...playlists].find((p) => p.id === playlistId);
    const currentIds = found?.trackIds || [];
    if (currentIds.includes(trackId)) return;
    const nextIds = [...currentIds, trackId];
    const nowIso = new Date().toISOString();
    const updatedObj = found ? { ...found, trackIds: nextIds, updatedAt: nowIso } : { id: playlistId, trackIds: nextIds, ownerId: firebaseUser?.uid || '', updatedAt: nowIso };
    setMyPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, trackIds: nextIds } : p)));
    setRawPublicPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, trackIds: nextIds } : p)));
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const syncRes = await syncOwnItemToSupabase('playlists', updatedObj as unknown as Record<string, unknown>);
      if (!syncRes.ok) throw new Error(syncRes.error || 'Could not update playlist in Supabase.');
      return;
    }
    try {
      await updateDoc(doc(db, 'playlists', playlistId), {
        trackIds: nextIds,
        updatedAt: serverTimestamp(),
      });
      void syncOwnItemToSupabase('playlists', updatedObj as unknown as Record<string, unknown>);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `playlists/${playlistId}`);
    }
  };

  const removeTrackFromPlaylist = async (playlistId: string, trackId: string) => {
    const found = [...myPlaylists, ...playlists].find((p) => p.id === playlistId);
    const currentIds = found?.trackIds || [];
    const nextIds = currentIds.filter((id) => id !== trackId);
    const nowIso = new Date().toISOString();
    const updatedObj = found ? { ...found, trackIds: nextIds, updatedAt: nowIso } : { id: playlistId, trackIds: nextIds, ownerId: firebaseUser?.uid || '', updatedAt: nowIso };
    setMyPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, trackIds: nextIds } : p)));
    setRawPublicPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, trackIds: nextIds } : p)));
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const syncRes = await syncOwnItemToSupabase('playlists', updatedObj as unknown as Record<string, unknown>);
      if (!syncRes.ok) throw new Error(syncRes.error || 'Could not update playlist in Supabase.');
      return;
    }
    try {
      await updateDoc(doc(db, 'playlists', playlistId), {
        trackIds: nextIds,
        updatedAt: serverTimestamp(),
      });
      void syncOwnItemToSupabase('playlists', updatedObj as unknown as Record<string, unknown>);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `playlists/${playlistId}`);
    }
  };

  const deletePlaylist = async (playlistId: string) => {
    setMyPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    setRawPublicPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const delRes = await mirrorDeleteToSupabase('playlists', playlistId);
      if (!delRes.ok) throw new Error(delRes.error || 'Could not delete playlist from Supabase.');
      return;
    }
    try {
      await deleteDoc(doc(db, 'playlists', playlistId));
      void mirrorDeleteToSupabase('playlists', playlistId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `playlists/${playlistId}`);
    }
  };

  const uploadVideoRecord = async (data: {
    title: string;
    artistName?: string;
    thumbnailUrl: string;
    ogImageUrl?: string;
    mobileThumbnailUrl?: string;
    thumbnailVariants?: ThumbnailVariants;
    imageAlt?: string;
    seoTitle?: string;
    seoDescription?: string;
    publicUrl?: string;
    videoUrl?: string;
    youtubeId?: string;
    sourceType: 'device' | 'youtube';
    category: 'music' | 'interview' | 'documentary' | 'short' | 'live';
    duration?: string;
    description?: string;
    channelName?: string;
    fileHash?: string;
    uploadAuthToken?: string;
    paymentReference?: string;
  }) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required to upload videos.');
    const id = makeId('video');
    const slug = makeContentSlug(data.title, id);
    const releaseDate = new Date().toISOString().split('T')[0];
    const resolvedArtistName = (data.artistName || '').trim().slice(0, 120) || currentProfile.displayName;
    const artistLabel = (data.artistName || '').trim() || data.channelName?.trim() || currentProfile.displayName;
    const metaFields = buildVideoMetadataFields({
      id,
      slug,
      title: data.title,
      artistName: artistLabel,
      category: data.category,
      description: data.description,
      thumbnailUrl: data.thumbnailUrl,
      ogImageUrl: data.ogImageUrl,
      mobileThumbnailUrl: data.mobileThumbnailUrl,
      thumbnailVariants: data.thumbnailVariants,
    });
    const corePayload = cleanObject({
      id,
      slug,
      title: data.title.trim(),
      artistId: firebaseUser.uid,
      artistName: resolvedArtistName,
      channelName: data.channelName?.trim() || 'Zedvevo Videos',
      thumbnailUrl: data.thumbnailUrl,
      videoUrl: data.videoUrl,
      youtubeId: data.youtubeId,
      sourceType: data.sourceType,
      category: data.category,
      duration: data.duration,
      description: data.description?.trim() || metaFields.seoDescription,
      releaseDate,
      views: 0,
      likes: 0,
      commentsCount: 0,
      isPublished: true,
      isPaidPublish: Boolean(data.paymentReference || currentPrivateUser?.isSubscribed),
      paymentReference: data.paymentReference,
      fileHash: data.fileHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const fullPayload = cleanObject({
      ...corePayload,
      ogImageUrl: data.ogImageUrl || metaFields.ogImageUrl,
      mobileThumbnailUrl: data.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
      thumbnailVariants: data.thumbnailVariants || metaFields.thumbnailVariants,
      imageAlt: data.imageAlt || metaFields.imageAlt,
      seoTitle: data.seoTitle || metaFields.seoTitle,
      seoDescription: data.seoDescription || metaFields.seoDescription,
      publicUrl: data.publicUrl || metaFields.publicUrl,
      mediaType: 'video',
    });
    const nowIso = new Date().toISOString();
    const localVideo = {
      ...fullPayload,
      createdAt: nowIso,
      updatedAt: nowIso,
    } as unknown as VideoItem;
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const syncRes = await syncOwnItemToSupabase(
        'videos',
        {
          ...fullPayload,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        { uploadAuthToken: data.uploadAuthToken, forceServerGate: true }
      );
      if (!syncRes.ok) {
        throw new Error(syncRes.error || 'Could not save video to Supabase.');
      }
    } else {
      try {
        try {
          await setDoc(doc(db, 'videos', id), fullPayload);
        } catch (firstErr) {
          if (!isPermissionDeniedFirestoreError(firstErr)) throw firstErr;
          await setDoc(doc(db, 'videos', id), corePayload);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `videos/${id}`);
      }
      void syncOwnItemToSupabase(
        'videos',
        {
          ...fullPayload,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        { uploadAuthToken: data.uploadAuthToken, forceServerGate: true }
      );
    }
    setMyVideos((prev) => [localVideo, ...prev.filter((v) => v.id !== id)]);
    setRawPublicVideos((prev) => [localVideo, ...prev.filter((v) => v.id !== id)]);
    void triggerPushEventApi({
      category: 'video',
      title: `New Video: ${data.title.trim()}`,
      body: `${resolvedArtistName} just published a new video on Zedvevo. Tap to watch!`,
      url: `/video/${slug || id}`,
      image: /^https:\/\//i.test(data.thumbnailUrl || '') ? data.thumbnailUrl : undefined,
    });
    void registerShareMetadata({
      type: 'video',
      id,
      slug,
      title: data.title.trim(),
      description: data.description?.trim() || metaFields.seoDescription,
      imageUrl: data.ogImageUrl || metaFields.ogImageUrl,
      ogImageUrl: data.ogImageUrl || metaFields.ogImageUrl,
      mobileThumbnailUrl: data.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
      imageAlt: data.imageAlt || metaFields.imageAlt,
      seoTitle: data.seoTitle || metaFields.seoTitle,
      seoDescription: data.seoDescription || metaFields.seoDescription,
      category: data.category,
      duration: data.duration,
      releaseDate,
      authorName: artistLabel,
      youtubeId: data.youtubeId,
      isPublished: true,
    });
    const rawVidImg = data.ogImageUrl || metaFields.ogImageUrl || data.thumbnailUrl || '';
    const absVidImg = rawVidImg
      ? rawVidImg.startsWith('http')
        ? rawVidImg
        : `${window.location.origin}${rawVidImg.startsWith('/') ? '' : '/'}${rawVidImg}`
      : undefined;
    const absVidUrl =
      data.sourceType === 'device' && data.videoUrl
        ? data.videoUrl.startsWith('http')
          ? data.videoUrl
          : `${window.location.origin}${data.videoUrl.startsWith('/') ? '' : '/'}${data.videoUrl}`
        : undefined;
    void triggerMetaAutoPublish({
      mediaId: id,
      mediaType: 'video',
      title: data.title.trim(),
      artistName: artistLabel,
      linkUrl: buildPublicShareUrl('video', slug),
      imageUrl: absVidImg,
      videoUrl: absVidUrl,
    });
    void recordActivityLog({
      actionType: 'video_uploaded',
      affectedRecordId: id,
      targetType: 'video',
      newValues: { title: data.title.trim(), sourceType: data.sourceType },
    });
    return id;
  };

  const updateVideoDetails = async (
    videoId: string,
    updates: Partial<
      Pick<
        VideoItem,
        | 'title'
        | 'thumbnailUrl'
        | 'ogImageUrl'
        | 'mobileThumbnailUrl'
        | 'thumbnailVariants'
        | 'imageAlt'
        | 'seoTitle'
        | 'seoDescription'
        | 'publicUrl'
        | 'category'
        | 'description'
        | 'channelName'
        | 'downloadPermitted'
        | 'isPublished'
      >
    >
  ) => {
    const existingVid = [...myVideos, ...videos].find((v) => v.id === videoId);
    const nextTitle = (updates.title ?? existingVid?.title ?? 'Zedvevo Video').trim();
    const nextArtist = updates.channelName ?? existingVid?.artistName ?? existingVid?.channelName ?? currentProfile?.displayName ?? 'Zedvevo Videos';
    const nextCat = updates.category ?? existingVid?.category ?? 'music';
    const nextThumb = (updates.thumbnailUrl ?? existingVid?.thumbnailUrl ?? '').trim();
    const nextDesc = (updates.description ?? existingVid?.description ?? '').trim();
    const slug = existingVid?.slug || makeContentSlug(nextTitle, videoId);
    const metaFields = buildVideoMetadataFields({
      id: videoId,
      slug,
      title: nextTitle,
      artistName: nextArtist,
      category: nextCat,
      description: nextDesc,
      thumbnailUrl: nextThumb,
      ogImageUrl: updates.ogImageUrl,
      mobileThumbnailUrl: updates.mobileThumbnailUrl,
      thumbnailVariants: updates.thumbnailVariants,
    });

    const coreUpdates = cleanObject({
      title: updates.title,
      thumbnailUrl: updates.thumbnailUrl,
      category: updates.category,
      description: updates.description,
      channelName: updates.channelName,
      downloadPermitted: updates.downloadPermitted,
      isPublished: updates.isPublished,
      slug,
      updatedAt: serverTimestamp(),
    });
    const fullUpdates = cleanObject({
      ...coreUpdates,
      ogImageUrl: updates.ogImageUrl || metaFields.ogImageUrl,
      mobileThumbnailUrl: updates.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
      thumbnailVariants: updates.thumbnailVariants || metaFields.thumbnailVariants,
      imageAlt: updates.imageAlt || metaFields.imageAlt,
      seoTitle: updates.seoTitle || metaFields.seoTitle,
      seoDescription: updates.seoDescription || metaFields.seoDescription,
      publicUrl: updates.publicUrl || metaFields.publicUrl,
      mediaType: 'video',
    });

    const nowIso = new Date().toISOString();
    const mergedVideo = existingVid
      ? ({
          ...existingVid,
          ...(cleanObject({
            title: updates.title,
            thumbnailUrl: updates.thumbnailUrl,
            category: updates.category,
            description: updates.description,
            channelName: updates.channelName,
            downloadPermitted: updates.downloadPermitted,
            isPublished: updates.isPublished,
            slug,
            ogImageUrl: updates.ogImageUrl || metaFields.ogImageUrl,
            mobileThumbnailUrl: updates.mobileThumbnailUrl || metaFields.mobileThumbnailUrl,
            thumbnailVariants: updates.thumbnailVariants || metaFields.thumbnailVariants,
            imageAlt: updates.imageAlt || metaFields.imageAlt,
            seoTitle: updates.seoTitle || metaFields.seoTitle,
            seoDescription: updates.seoDescription || metaFields.seoDescription,
            publicUrl: updates.publicUrl || metaFields.publicUrl,
          }) as Partial<VideoItem>),
          updatedAt: nowIso as unknown as VideoItem['updatedAt'],
        })
      : null;
    if (mergedVideo) {
      setRawPublicVideos((prev) => prev.map((v) => (v.id === videoId ? mergedVideo : v)));
      setMyVideos((prev) => prev.map((v) => (v.id === videoId ? mergedVideo : v)));
      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const syncRes = await syncOwnItemToSupabase('videos', {
          ...(mergedVideo as unknown as Record<string, unknown>),
          id: videoId,
        });
        if (!syncRes.ok) {
          throw new Error(syncRes.error || 'Could not save video changes to Supabase.');
        }
      } else {
        void syncOwnItemToSupabase('videos', { ...(mergedVideo as unknown as Record<string, unknown>), id: videoId });
      }
    } else if (FIRESTORE_CATALOG_DISCONNECTED) {
      throw new Error('Video not found.');
    }

    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      try {
        try {
          await updateDoc(doc(db, 'videos', videoId), fullUpdates);
        } catch (firstErr) {
          if (!isPermissionDeniedFirestoreError(firstErr)) throw firstErr;
          await updateDoc(doc(db, 'videos', videoId), coreUpdates);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `videos/${videoId}`);
      }
    }
    void registerShareMetadata({
      type: 'video',
      id: videoId,
      slug,
      title: nextTitle,
      description: nextDesc || metaFields.seoDescription,
      imageUrl: metaFields.ogImageUrl,
      ogImageUrl: metaFields.ogImageUrl,
      mobileThumbnailUrl: metaFields.mobileThumbnailUrl,
      imageAlt: metaFields.imageAlt,
      seoTitle: metaFields.seoTitle,
      seoDescription: metaFields.seoDescription,
      category: nextCat,
      duration: existingVid?.duration,
      releaseDate: existingVid?.releaseDate,
      views: existingVid?.views,
      likes: existingVid?.likes,
      authorName: nextArtist,
      youtubeId: existingVid?.youtubeId,
      isPublished: updates.isPublished ?? existingVid?.isPublished ?? true,
    });
    await recordActivityLog({
      actionType: 'video_updated',
      affectedRecordId: videoId,
      targetType: 'video',
      previousValues: existingVid ? { title: existingVid.title, thumbnailUrl: existingVid.thumbnailUrl } : undefined,
      newValues: { title: nextTitle, thumbnailUrl: nextThumb },
    });
  };

  const createFeedPost = async (data: {
    content: string;
    mediaUrl?: string;
    mediaType: 'none' | 'image' | 'video' | 'track';
    trackId?: string;
    isSponsored?: boolean;
  }) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required to post.');
    const id = makeId('post');
    const slug = makeContentSlug(data.content.slice(0, 48), id);
    const payload = cleanObject({
      id,
      slug,
      userId: firebaseUser.uid,
      userName: currentProfile.displayName,
      userAvatar: currentProfile.avatarUrl,
      userRole: isAdmin ? 'admin' : currentProfile.role,
      content: data.content.trim(),
      mediaUrl: data.mediaUrl,
      mediaType: data.mediaType,
      trackId: data.trackId,
      likes: 0,
      commentsCount: 0,
      reposts: 0,
      isSponsored: Boolean(data.isSponsored && isAdmin),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const nowIso = new Date().toISOString();
    const localPost = {
      ...payload,
      createdAt: nowIso,
      updatedAt: nowIso,
    } as unknown as FeedPost;
    setFeedPosts((prev) => [localPost, ...prev.filter((p) => p.id !== id)]);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const syncRes = await syncOwnItemToSupabase('feed_posts', {
        ...payload,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      if (!syncRes.ok) {
        throw new Error(syncRes.error || 'Could not publish feed post to Supabase.');
      }
    } else {
      try {
        await setDoc(doc(db, 'feedPosts', id), payload);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `feedPosts/${id}`);
      }
      void syncOwnItemToSupabase('feed_posts', {
        ...payload,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    void registerShareMetadata({
      type: 'post',
      id,
      slug,
      title: `${currentProfile.displayName} on Zedvevo`,
      description: data.content.trim().slice(0, 180),
      imageUrl: data.mediaType === 'image' ? data.mediaUrl : currentProfile.avatarUrl,
      authorName: currentProfile.displayName,
      isPublished: true,
    });
  };

  const fetchPostComments = async (postId: string): Promise<FeedComment[]> => {
    const serverComments = await fetchServerComments(postId, 'feed');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      return serverComments;
    }
    try {
      const q = query(
        collection(db, 'feedPosts', postId, 'comments'),
        where('postId', '==', postId),
        limit(60)
      );
      const snap = await getDocs(q);
      const fsComments = snap.docs.map((d) => d.data() as FeedComment);
      return mergeCommentsById(fsComments, serverComments);
    } catch {
      return serverComments;
    }
  };

  const addPostComment = async (
    postId: string,
    content: string,
    replyTo?: { parentCommentId?: string; replyToUserName?: string; replyToUserId?: string }
  ) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required to comment.');
    const commentId = makeId('cmt');
    const nowIso = new Date().toISOString();
    const targetPost = feedPosts.find((p) => p.id === postId);
    const commentObj: FeedComment = {
      id: commentId,
      postId,
      userId: firebaseUser.uid,
      userName: currentProfile.displayName,
      ...(currentProfile.avatarUrl ? { userAvatar: currentProfile.avatarUrl } : {}),
      content: content.trim(),
      ...(replyTo?.parentCommentId ? { parentCommentId: replyTo.parentCommentId } : {}),
      ...(replyTo?.replyToUserName ? { replyToUserName: replyTo.replyToUserName } : {}),
      createdAt: nowIso,
    };
    setFeedPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, commentsCount: Math.max(0, Number(p.commentsCount || 0)) + 1 } : p
      )
    );
    void sendEngagementMetric({
      targetType: 'feed',
      targetId: postId,
      action: 'comment',
      baseCount: Number(targetPost?.commentsCount || 0),
      comment: commentObj,
    });
    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      try {
        const batch = writeBatch(db);
        batch.set(
          doc(db, 'feedPosts', postId, 'comments', commentId),
          cleanObject({
            ...commentObj,
            createdAt: serverTimestamp(),
          })
        );
        batch.update(doc(db, 'feedPosts', postId), {
          commentsCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();

        if (replyTo?.replyToUserId && replyTo.replyToUserId !== firebaseUser.uid) {
          const notifId = makeId('notif');
          setDoc(doc(db, 'notifications', notifId), {
            id: notifId,
            userId: replyTo.replyToUserId,
            title: 'New Reply',
            message: `${currentProfile.displayName} replied to your comment: "${content.trim().slice(0, 80)}"`,
            type: 'reply',
            read: false,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        } else if (targetPost && targetPost.userId !== firebaseUser.uid) {
          const notifId = makeId('notif');
          setDoc(doc(db, 'notifications', notifId), {
            id: notifId,
            userId: targetPost.userId,
            title: 'New Comment',
            message: `${currentProfile.displayName} commented on your post: "${content.trim().slice(0, 80)}"`,
            type: 'comment',
            read: false,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
      } catch {
        // Comment is already recorded in state and server engagement ledger
      }
    }
    void recordActivityLog({
      actionType: 'comment_created',
      affectedRecordId: postId,
      targetType: 'feed',
      newValues: { commentId, content: content.trim().slice(0, 120) },
    });
  };

  const toggleSavePost = async (postId: string) => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    const alreadySaved = savedPostIds.has(postId);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setSavedPostIds((prev) => {
        const next = new Set(prev);
        if (alreadySaved) next.delete(postId);
        else next.add(postId);
        return next;
      });
      return;
    }
    const saveId = `${postId}_${firebaseUser.uid}`.slice(0, 155);
    const ref = doc(db, 'savedPosts', saveId);
    try {
      if (alreadySaved) {
        await deleteDoc(ref);
      } else {
        await setDoc(ref, {
          id: saveId,
          postId,
          userId: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `savedPosts/${saveId}`);
    }
  };

  const fetchVideoComments = async (videoId: string): Promise<VideoComment[]> => {
    const cleanId = videoId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const serverComments = await fetchServerComments(cleanId, 'feed');
      return serverComments.map((c) => ({
        id: c.id,
        videoId: cleanId,
        userId: c.userId,
        userName: c.userName,
        userAvatar: c.userAvatar,
        content: c.content,
        parentCommentId: c.parentCommentId,
        replyToUserName: c.replyToUserName,
        createdAt: c.createdAt,
      }));
    }
    try {
      const q = query(
        collection(db, 'videos', cleanId, 'comments'),
        where('videoId', '==', cleanId),
        limit(60)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as VideoComment)
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
    } catch {
      return [];
    }
  };

  const addVideoComment = async (
    videoId: string,
    content: string,
    replyTo?: { parentCommentId?: string; replyToUserName?: string; replyToUserId?: string }
  ) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required to comment.');
    const cleanVidId = videoId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    const commentId = makeId('vcmt');
    const nowIso = new Date().toISOString();
    const targetVideo = videos.find((v) => v.id === cleanVidId);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const commentObj: FeedComment = {
        id: commentId,
        postId: cleanVidId,
        userId: firebaseUser.uid,
        userName: currentProfile.displayName,
        ...(currentProfile.avatarUrl ? { userAvatar: currentProfile.avatarUrl } : {}),
        content: content.trim(),
        ...(replyTo?.parentCommentId ? { parentCommentId: replyTo.parentCommentId } : {}),
        ...(replyTo?.replyToUserName ? { replyToUserName: replyTo.replyToUserName } : {}),
        createdAt: nowIso,
      };
      setRawPublicVideos((prev) =>
        prev.map((v) => (v.id === cleanVidId ? { ...v, commentsCount: Math.max(0, Number(v.commentsCount || 0)) + 1 } : v))
      );
      void sendEngagementMetric({
        targetType: 'feed',
        targetId: cleanVidId,
        action: 'comment',
        baseCount: Number(targetVideo?.commentsCount || 0),
        comment: commentObj,
      });
      void recordActivityLog({
        actionType: 'comment_created',
        affectedRecordId: cleanVidId,
        targetType: 'video',
        newValues: { commentId, content: content.trim().slice(0, 120) },
      });
      return;
    }
    try {
      await setDoc(
        doc(db, 'videos', cleanVidId, 'comments', commentId),
        cleanObject({
          id: commentId,
          videoId: cleanVidId,
          userId: firebaseUser.uid,
          userName: currentProfile.displayName,
          userAvatar: currentProfile.avatarUrl,
          content: content.trim(),
          parentCommentId: replyTo?.parentCommentId,
          replyToUserName: replyTo?.replyToUserName,
          createdAt: serverTimestamp(),
        })
      );

      if (targetVideo) {
        updateDoc(doc(db, 'videos', cleanVidId), {
          commentsCount: increment(1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      if (replyTo?.replyToUserId && replyTo.replyToUserId !== firebaseUser.uid) {
        const notifId = makeId('notif');
        setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: replyTo.replyToUserId,
          title: 'New Video Reply',
          message: `${currentProfile.displayName} replied on video: "${content.trim().slice(0, 80)}"`,
          type: 'reply',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      } else if (targetVideo && targetVideo.artistId !== firebaseUser.uid) {
        const notifId = makeId('notif');
        setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: targetVideo.artistId,
          title: 'New Video Comment',
          message: `${currentProfile.displayName} commented on "${targetVideo.title}": "${content.trim().slice(0, 70)}"`,
          type: 'comment',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `videos/${cleanVidId}/comments/${commentId}`);
    }
    void recordActivityLog({
      actionType: 'comment_created',
      affectedRecordId: cleanVidId,
      targetType: 'video',
      newValues: { commentId, content: content.trim().slice(0, 120) },
    });
  };

  const shareContent = async (params: {
    type: ShareContentType;
    id: string;
    slug?: string;
    title: string;
    description?: string;
    imageUrl?: string;
    ogImageUrl?: string;
    imageAlt?: string;
    authorName?: string;
    featuring?: string;
    categoryName?: string;
    views?: number;
    plays?: number;
    youtubeId?: string;
    targetUserId?: string;
  }): Promise<{ url: string; method: 'native' | 'clipboard' }> => {
    const slugOrId = params.slug || params.id;
    const url = buildPublicShareUrl(params.type, slugOrId);

    let matchedOgImage = params.ogImageUrl || params.imageUrl;
    let matchedMobImage: string | undefined;
    let matchedAlt: string | undefined = params.imageAlt;
    let matchedSeoTitle: string | undefined;
    let matchedSeoDesc: string | undefined;
    let matchedGenre: string | undefined;
    let matchedCategory: string | undefined = params.categoryName;
    let matchedDuration: string | undefined;
    let matchedReleaseDate: string | undefined;
    let matchedPlays: number | undefined = params.plays;
    let matchedViews: number | undefined = params.views;
    let matchedLikes: number | undefined;
    let matchedFeaturing: string | undefined = params.featuring;

    if (params.type === 'song') {
      const t = tracks.find((item) => item.id === params.id || item.slug === slugOrId);
      if (t) {
        const art = resolveTrackArtwork(t);
        matchedOgImage = art.og1200 || matchedOgImage;
        matchedMobImage = art.mobile480;
        matchedAlt = art.alt;
        matchedSeoTitle = t.seoTitle;
        matchedSeoDesc = t.seoDescription;
        matchedGenre = t.genre;
        matchedDuration = t.duration;
        matchedReleaseDate = t.releaseDate;
        matchedPlays = t.plays;
        matchedViews = matchedViews ?? t.plays;
        matchedLikes = t.likes;
        matchedFeaturing = matchedFeaturing || t.featuring || undefined;
      }
    } else if (params.type === 'video') {
      const v = videos.find((item) => item.id === params.id || item.slug === slugOrId);
      if (v) {
        const art = resolveVideoArtwork(v);
        matchedOgImage = art.og1200 || matchedOgImage;
        matchedMobImage = art.mobile480;
        matchedAlt = art.alt;
        matchedSeoTitle = v.seoTitle;
        matchedSeoDesc = v.seoDescription;
        matchedCategory = v.category;
        matchedDuration = v.duration;
        matchedReleaseDate = v.releaseDate;
        matchedViews = v.views;
        matchedLikes = v.likes;
      }
    } else if (params.type === 'album') {
      const a = albums.find((item) => item.id === params.id || makeContentSlug(item.title, item.id) === slugOrId);
      if (a) {
        matchedOgImage = a.ogImageUrl || a.coverUrl || matchedOgImage;
        matchedMobImage = a.mobileThumbnailUrl;
        matchedAlt = a.imageAlt || `${a.title} by ${a.artistName} — Zedvevo Album`;
        matchedGenre = a.genre;
        matchedReleaseDate = a.releaseDate;
      }
    } else if (params.type === 'playlist') {
      const pl = playlists.find((item) => item.id === params.id || makeContentSlug(item.title, item.id) === slugOrId);
      if (pl) {
        const firstTrack = tracks.find((t) => pl.trackIds.includes(t.id));
        matchedOgImage = pl.coverUrl || firstTrack?.coverUrl || matchedOgImage;
        matchedAlt = `${pl.title} playlist on Zedvevo`;
      }
    } else if (params.type === 'nominee') {
      const n = awardNominees.find((item) => item.id === params.id);
      if (n) {
        const cat = awardCategories.find((c) => c.id === n.categoryId);
        matchedCategory = matchedCategory || cat?.name || 'Zedvevo Local Awards';
        matchedOgImage = n.photoUrl || matchedOgImage;
      }
    }

    const derived = deriveVariantsFromManagedUrl(matchedOgImage);
    void registerShareMetadata({
      type: params.type,
      id: params.id,
      slug: params.slug,
      title: params.title,
      description: params.description,
      imageUrl: derived?.og1200 || matchedOgImage,
      ogImageUrl: derived?.og1200 || matchedOgImage,
      mobileThumbnailUrl: matchedMobImage || derived?.mobile480,
      imageAlt: matchedAlt,
      seoTitle: matchedSeoTitle,
      seoDescription: matchedSeoDesc,
      genre: matchedGenre,
      category: matchedCategory,
      categoryName: matchedCategory,
      featuring: matchedFeaturing,
      duration: matchedDuration,
      releaseDate: matchedReleaseDate,
      plays: matchedPlays,
      views: matchedViews,
      likes: matchedLikes,
      authorName: params.authorName,
      youtubeId: params.youtubeId,
      isPublished: true,
    });

    if (params.type === 'post' && firebaseUser) {
      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const targetPost = feedPosts.find((p) => p.id === params.id);
        if (targetPost) {
          const updatedPost = { ...targetPost, reposts: Math.max(0, Number(targetPost.reposts || 0)) + 1 };
          setFeedPosts((prev) => prev.map((p) => (p.id === params.id ? updatedPost : p)));
        }
      } else {
        updateDoc(doc(db, 'feedPosts', params.id), {
          reposts: increment(1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }

    if (params.targetUserId && firebaseUser && currentProfile && params.targetUserId !== firebaseUser.uid) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        const notifId = makeId('notif');
        setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: params.targetUserId,
          title: 'Content Shared',
          message: `${currentProfile.displayName} shared "${params.title.slice(0, 70)}".`,
          type: 'share',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    }

    try {
      if (navigator.share) {
        await navigator.share({
          title: params.title,
          text: params.description || `Check this out on Zedvevo`,
          url,
        });
        return { url, method: 'native' };
      }
    } catch {
      // Fallback to clipboard
    }

    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard might fail in non-focused state; url still returned
    }
    return { url, method: 'clipboard' };
  };

  const submitContentReport = async (params: {
    targetType: ContentReport['targetType'];
    targetId: string;
    targetTitle?: string;
    reason: string;
    details?: string;
  }) => {
    if (!firebaseUser || !currentProfile) {
      openAuthModal('login');
      throw new Error('Please sign in to submit a moderation report.');
    }
    const id = makeId('rep');
    const nowIso = new Date().toISOString();
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nextReport: ContentReport = {
        id,
        targetType: params.targetType,
        targetId: params.targetId.slice(0, 128),
        targetTitle: params.targetTitle?.slice(0, 200),
        reporterId: firebaseUser.uid,
        reporterName: currentProfile.displayName,
        reason: params.reason.trim().slice(0, 120),
        details: params.details?.trim().slice(0, 1000),
        status: 'open',
        createdAt: nowIso as unknown as ContentReport['createdAt'],
      };
      setReports((prev) => [nextReport, ...prev]);
      void recordActivityLog({
        actionType: 'report_updated',
        affectedRecordId: id,
        targetType: params.targetType,
        newValues: { reason: nextReport.reason, targetId: nextReport.targetId, status: 'open' },
        details: `Submitted moderation report on ${params.targetType} (${params.targetId})`,
      });
      return;
    }
    try {
      await setDoc(
        doc(db, 'reports', id),
        cleanObject({
          id,
          targetType: params.targetType,
          targetId: params.targetId.slice(0, 128),
          targetTitle: params.targetTitle?.slice(0, 200),
          reporterId: firebaseUser.uid,
          reporterName: currentProfile.displayName,
          reason: params.reason.trim().slice(0, 120),
          details: params.details?.trim().slice(0, 1000),
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `reports/${id}`);
    }
  };

  const labelAddManagedArtist = async (artistUid: string) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required.');
    const existing = currentProfile.managedArtistIds || [];
    if (existing.includes(artistUid)) return;
    const nextIds = [...existing, artistUid];
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nextProfile = { ...currentProfile, managedArtistIds: nextIds };
      setCurrentProfile(nextProfile);
      setProfiles((prev) => prev.map((p) => (p.uid === firebaseUser.uid ? nextProfile : p)));
      const res = await syncOwnItemToSupabase('public_profiles', {
        ...(nextProfile as unknown as Record<string, unknown>),
        id: firebaseUser.uid,
        uid: firebaseUser.uid,
        updatedAt: new Date().toISOString(),
      });
      if (!res.ok) throw new Error(res.error || 'Could not update managed artists in Supabase.');
      return;
    }
    try {
      await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
        managedArtistIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${firebaseUser.uid}`);
    }
  };

  const labelRemoveManagedArtist = async (artistUid: string) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required.');
    const existing = currentProfile.managedArtistIds || [];
    const nextIds = existing.filter((id) => id !== artistUid);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nextProfile = { ...currentProfile, managedArtistIds: nextIds };
      setCurrentProfile(nextProfile);
      setProfiles((prev) => prev.map((p) => (p.uid === firebaseUser.uid ? nextProfile : p)));
      const res = await syncOwnItemToSupabase('public_profiles', {
        ...(nextProfile as unknown as Record<string, unknown>),
        id: firebaseUser.uid,
        uid: firebaseUser.uid,
        updatedAt: new Date().toISOString(),
      });
      if (!res.ok) throw new Error(res.error || 'Could not update managed artists in Supabase.');
      return;
    }
    try {
      await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
        managedArtistIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${firebaseUser.uid}`);
    }
  };

  // Real Social Graph: Optimistic Follow / Unfollow + Rollback + Followers/Following lists + Notification
  const toggleFollowArtist = async (artistId: string) => {
    if (!firebaseUser || !currentProfile) {
      openAuthModal('login');
      return;
    }
    if (artistId === firebaseUser.uid) return;
    if (followPendingRef.current.has(artistId)) return;
    followPendingRef.current.add(artistId);

    const followId = `${firebaseUser.uid}_${artistId}`;
    const wasFollowing = followedArtistIds.has(artistId);
    const targetProf = profiles.find((p) => p.uid === artistId);
    const targetEmail = String(targetProf?.contactEmail || '').trim().toLowerCase();
    const isTargetAdmin =
      String(targetProf?.role || '').toLowerCase() === 'admin' ||
      Boolean(targetEmail && SUPER_ADMIN_EMAILS.has(targetEmail));
    if (wasFollowing && isTargetAdmin) {
      followPendingRef.current.delete(artistId);
      return;
    }
    const delta = wasFollowing ? -1 : 1;

    // Optimistic snapshot for rollback
    const prevFollowed = new Set(followedArtistIds);
    const prevProfiles = profiles;
    const prevArtistProfiles = artistProfiles;
    const prevCurrentProfile = currentProfile;

    const nextFollowed = new Set(followedArtistIds);
    if (wasFollowing) {
      nextFollowed.delete(artistId);
    } else {
      nextFollowed.add(artistId);
    }
    setFollowedArtistIds(nextFollowed);
    writeFollowedIdsLocal(firebaseUser.uid, nextFollowed);

    const nextFollowingIdsArr = Array.from(nextFollowed);

    setProfiles((prev) =>
      prev.map((p) => {
        if (p.uid === artistId) {
          const prevFids = Array.isArray(p.followerIds) ? p.followerIds : [];
          const nextFids = wasFollowing
            ? prevFids.filter((id) => id !== firebaseUser.uid)
            : Array.from(new Set([...prevFids, firebaseUser.uid]));
          return {
            ...p,
            followersCount: Math.max(0, (p.followersCount || 0) + delta),
            followerIds: nextFids,
          };
        }
        if (p.uid === firebaseUser.uid) {
          return {
            ...p,
            followingCount: Math.max(nextFollowingIdsArr.length, (p.followingCount || 0) + delta),
            followingIds: nextFollowingIdsArr,
          };
        }
        return p;
      })
    );
    setArtistProfiles((prev) =>
      prev.map((ap) => {
        if (ap.uid !== artistId) return ap;
        const prevFids = Array.isArray(ap.followerIds) ? ap.followerIds : [];
        const nextFids = wasFollowing
          ? prevFids.filter((id) => id !== firebaseUser.uid)
          : Array.from(new Set([...prevFids, firebaseUser.uid]));
        return {
          ...ap,
          followersCount: Math.max(0, (ap.followersCount || 0) + delta),
          followerIds: nextFids,
        };
      })
    );
    setCurrentProfile((prev) =>
      prev
        ? {
            ...prev,
            followingCount: Math.max(nextFollowingIdsArr.length, (prev.followingCount || 0) + delta),
            followingIds: nextFollowingIdsArr,
          }
        : prev
    );

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      try {
        const res = await toggleFollowInSupabase(
          artistId,
          wasFollowing ? 'unfollow' : 'follow',
          {
            displayName: currentProfile.displayName,
            avatarUrl: currentProfile.avatarUrl,
          }
        );
        if (res.ok) {
          const reconciledFollowed = new Set(res.followingIds || nextFollowingIdsArr);
          setFollowedArtistIds(reconciledFollowed);
          writeFollowedIdsLocal(firebaseUser.uid, reconciledFollowed);
          const serverFollowersCount =
            typeof res.followersCount === 'number' ? res.followersCount : undefined;
          const serverFollowingCount =
            typeof res.followingCount === 'number' ? res.followingCount : undefined;
          setProfiles((prev) =>
            prev.map((p) => {
              if (p.uid === artistId) {
                return {
                  ...p,
                  ...(serverFollowersCount !== undefined ? { followersCount: serverFollowersCount } : {}),
                  ...(res.followerIds ? { followerIds: res.followerIds } : {}),
                };
              }
              if (p.uid === firebaseUser.uid) {
                return {
                  ...p,
                  ...(serverFollowingCount !== undefined ? { followingCount: serverFollowingCount } : {}),
                  ...(res.followingIds ? { followingIds: res.followingIds } : {}),
                };
              }
              return p;
            })
          );
          if (serverFollowersCount !== undefined) {
            setArtistProfiles((prev) =>
              prev.map((ap) =>
                ap.uid === artistId
                  ? {
                      ...ap,
                      followersCount: serverFollowersCount,
                      ...(res.followerIds ? { followerIds: res.followerIds } : {}),
                    }
                  : ap
              )
            );
          }
          setCurrentProfile((prev) =>
            prev
              ? {
                  ...prev,
                  ...(serverFollowingCount !== undefined ? { followingCount: serverFollowingCount } : {}),
                  ...(res.followingIds ? { followingIds: res.followingIds } : {}),
                }
              : prev
          );
        } else if (res.code === 'write_unconfigured' || res.code === 'network_error') {
          // Keep optimistic local follow saved on this device until Vercel server write key is active
        } else {
          setFollowedArtistIds(prevFollowed);
          writeFollowedIdsLocal(firebaseUser.uid, prevFollowed);
          setProfiles(prevProfiles);
          setArtistProfiles(prevArtistProfiles);
          setCurrentProfile(prevCurrentProfile);
          throw new Error(res.error || 'Could not update follow status.');
        }
      } finally {
        followPendingRef.current.delete(artistId);
      }
      void recordActivityLog({
        actionType: 'follow_toggled',
        affectedRecordId: artistId,
        targetType: 'artist',
        previousValues: { following: wasFollowing },
        newValues: { following: !wasFollowing },
      });
      return;
    }

    try {
      const followRef = doc(db, 'artistFollowers', followId);
      const mirrorRef = doc(db, 'followers', followId);
      const existingSnap = await getDoc(followRef);
      const actuallyFollowing = existingSnap.exists();
      const batch = writeBatch(db);

      if (actuallyFollowing) {
        batch.delete(followRef);
        batch.delete(mirrorRef);
        batch.update(doc(db, 'publicProfiles', artistId), {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'publicProfiles', firebaseUser.uid), {
          followingCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        if (artistProfiles.some((ap) => ap.uid === artistId)) {
          batch.update(doc(db, 'artist_profiles', artistId), {
            followersCount: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } else {
        const followDoc = {
          followerId: firebaseUser.uid,
          artistId,
          createdAt: serverTimestamp(),
        };
        batch.set(followRef, followDoc);
        batch.set(mirrorRef, followDoc);
        batch.update(doc(db, 'publicProfiles', artistId), {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'publicProfiles', firebaseUser.uid), {
          followingCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        if (artistProfiles.some((ap) => ap.uid === artistId)) {
          batch.update(doc(db, 'artist_profiles', artistId), {
            followersCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();

        const notifId = makeId('notif');
        setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: artistId,
          title: 'New Follower',
          message: `${currentProfile.displayName} started following your profile on Zedvevo.`,
          type: 'follow',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      void recordActivityLog({
        actionType: 'follow_toggled',
        affectedRecordId: artistId,
        targetType: 'artist',
        previousValues: { following: wasFollowing },
        newValues: { following: !wasFollowing },
      });
    } catch (error) {
      // Rollback optimistic UI state if persistence fails
      setFollowedArtistIds(prevFollowed);
      writeFollowedIdsLocal(firebaseUser.uid, prevFollowed);
      setProfiles(prevProfiles);
      setArtistProfiles(prevArtistProfiles);
      setCurrentProfile(prevCurrentProfile);
      handleFirestoreError(error, OperationType.WRITE, `artistFollowers/${followId}`);
    } finally {
      followPendingRef.current.delete(artistId);
    }
  };

  const fetchProfileFollowers = async (uid: string): Promise<PublicProfile[]> => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const targetProfile = profiles.find((p) => p.uid === uid);
      const targetArtist = artistProfiles.find((a) => a.uid === uid);
      const idSet = new Set<string>([
        ...(Array.isArray(targetProfile?.followerIds) ? targetProfile!.followerIds! : []),
        ...(Array.isArray(targetArtist?.followerIds) ? targetArtist!.followerIds! : []),
      ]);
      if (firebaseUser && followedArtistIds.has(uid)) {
        idSet.add(firebaseUser.uid);
      }
      for (const p of profiles) {
        if (Array.isArray(p.followingIds) && p.followingIds.includes(uid)) {
          idSet.add(p.uid);
        }
      }
      return Array.from(idSet).map((fid): PublicProfile => {
        if (currentProfile && currentProfile.uid === fid) return currentProfile;
        const cached = profiles.find((p) => p.uid === fid);
        if (cached) return cached;
        const ap = artistProfiles.find((a) => a.uid === fid);
        return {
          uid: fid,
          displayName: ap?.artistName || `Zedvevo Listener (${fid.slice(0, 6)})`,
          role: ap ? 'artist' : 'listener',
          avatarUrl: ap?.avatarUrl,
          verified: Boolean(ap?.verified),
          followersCount: ap?.followersCount || 0,
          followingCount: ap?.followingCount || 0,
        };
      });
    }
    try {
      const snap = await getDocs(
        query(collection(db, 'artistFollowers'), where('artistId', '==', uid), limit(100))
      );
      const followerIds = Array.from(
        new Set(snap.docs.map((d) => (d.data() as { followerId: string }).followerId).filter(Boolean))
      );
      const resolved = await Promise.all(
        followerIds.map(async (fid): Promise<PublicProfile> => {
          if (currentProfile && currentProfile.uid === fid) return currentProfile;
          const cached = profiles.find((p) => p.uid === fid);
          if (cached) return cached;
          const docSnap = await getDoc(doc(db, 'publicProfiles', fid)).catch(() => null);
          if (docSnap?.exists()) return docSnap.data() as PublicProfile;
          const ap = artistProfiles.find((a) => a.uid === fid);
          return {
            uid: fid,
            displayName: ap?.artistName || `Zedvevo Listener (${fid.slice(0, 6)})`,
            role: ap ? 'artist' : 'listener',
            avatarUrl: ap?.avatarUrl,
            verified: Boolean(ap?.verified),
            followersCount: ap?.followersCount || 0,
            followingCount: ap?.followingCount || 0,
          };
        })
      );
      return resolved;
    } catch {
      return [];
    }
  };

  const fetchProfileFollowing = async (uid: string): Promise<PublicProfile[]> => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const targetProfile = profiles.find((p) => p.uid === uid);
      const idSet = new Set<string>(
        Array.isArray(targetProfile?.followingIds) ? targetProfile!.followingIds! : []
      );
      if (firebaseUser && firebaseUser.uid === uid) {
        for (const aid of followedArtistIds) idSet.add(aid);
      }
      return Array.from(idSet)
        .map((aid) => {
          const cached = profiles.find((p) => p.uid === aid);
          if (cached) return cached;
          const ap = artistProfiles.find((a) => a.uid === aid);
          if (!ap) return null;
          return {
            uid: ap.uid,
            displayName: ap.artistName,
            role: 'artist',
            avatarUrl: ap.avatarUrl,
            verified: Boolean(ap.verified),
            genre: ap.genre,
            followersCount: ap.followersCount || 0,
            followingCount: ap.followingCount || 0,
          } as PublicProfile;
        })
        .filter((p): p is PublicProfile => Boolean(p));
    }
    try {
      const snap = await getDocs(
        query(collection(db, 'artistFollowers'), where('followerId', '==', uid), limit(100))
      );
      const artistIds = Array.from(
        new Set(snap.docs.map((d) => (d.data() as { artistId: string }).artistId))
      );
      const resolved = await Promise.all(
        artistIds.map(async (aid) => {
          const cached = profiles.find((p) => p.uid === aid);
          if (cached) return cached;
          const docSnap = await getDoc(doc(db, 'publicProfiles', aid)).catch(() => null);
          return docSnap?.exists() ? (docSnap.data() as PublicProfile) : null;
        })
      );
      return resolved.filter((p): p is PublicProfile => Boolean(p));
    } catch {
      return [];
    }
  };

  // Unified Like / Unlike across Songs, Albums, Videos, Podcasts, Podcast Episodes, Feed Posts
  const toggleLikeItem = async (
    targetType: LikeTargetType,
    targetId: string,
    meta?: { title?: string; subtitle?: string; imageUrl?: string }
  ) => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    const cleanTargetId = targetId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 100);
    const lockKey = `${targetType}_${cleanTargetId}`;
    if (likePendingRef.current.has(lockKey)) return;
    likePendingRef.current.add(lockKey);

    const likeId = `${targetType}_${cleanTargetId}_${firebaseUser.uid}`.slice(0, 155);
    const likeRef = doc(db, 'likes', likeId);
    const legacyTrackRef = targetType === 'song' ? doc(db, 'trackLikes', `${cleanTargetId}_${firebaseUser.uid}`) : null;

    const alreadyLikedLocal =
      unifiedLikes.some((l) => l.targetType === targetType && l.targetId === cleanTargetId) ||
      (targetType === 'song' && legacyLikedTrackIds.has(cleanTargetId));
    const delta = alreadyLikedLocal ? -1 : 1;

    // Optimistically record like state locally and on the server engagement ledger immediately
    setUnifiedLikes((prev) => {
      const next = alreadyLikedLocal
        ? prev.filter((l) => !(l.targetType === targetType && l.targetId === cleanTargetId))
        : [
            {
              id: likeId,
              targetType,
              targetId: cleanTargetId,
              userId: firebaseUser.uid,
              ...(meta?.title ? { title: meta.title.slice(0, 190) } : {}),
              ...(meta?.subtitle ? { subtitle: meta.subtitle.slice(0, 150) } : {}),
              ...(meta?.imageUrl ? { imageUrl: meta.imageUrl } : {}),
              createdAt: new Date().toISOString(),
            } satisfies UnifiedLike,
            ...prev.filter((l) => !(l.targetType === targetType && l.targetId === cleanTargetId)),
          ];
      writeLocalLikes(firebaseUser.uid, next);
      return next;
    });
    if (targetType === 'song' && alreadyLikedLocal && legacyLikedTrackIds.has(cleanTargetId)) {
      setLegacyLikedTrackIds((prev) => {
        const next = new Set(prev);
        next.delete(cleanTargetId);
        return next;
      });
    }
    const bumpLikes = <T extends { id: string; likes?: number }>(list: T[]) =>
      list.map((item) =>
        item.id === cleanTargetId
          ? { ...item, likes: Math.max(0, Number(item.likes || 0) + delta) }
          : item
      );
    if (targetType === 'song') {
      setRawPublicTracks(bumpLikes);
      setAllTracksAdmin(bumpLikes);
      setMyTracks(bumpLikes);
    } else if (targetType === 'album') {
      setRawPublicAlbums(bumpLikes);
      setMyAlbums(bumpLikes);
    } else if (targetType === 'video') {
      setRawPublicVideos(bumpLikes);
      setMyVideos(bumpLikes);
    } else if (targetType === 'podcast') {
      setRawPodcasts(bumpLikes);
    } else if (targetType === 'podcast_episode') {
      setRawPodcastEpisodes(bumpLikes);
    } else if (targetType === 'feed') {
      setFeedPosts(bumpLikes);
    }

    void sendEngagementMetric({
      targetType,
      targetId: cleanTargetId,
      action: alreadyLikedLocal ? 'unlike' : 'like',
    });

    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      try {
        const [existingUnified, existingLegacy] = await Promise.all([
          getDoc(likeRef),
          legacyTrackRef ? getDoc(legacyTrackRef) : Promise.resolve(null),
        ]);

        const alreadyLiked = existingUnified.exists() || Boolean(existingLegacy?.exists());
        const batch = writeBatch(db);

        const parentCollection =
          targetType === 'song'
            ? 'musicTracks'
            : targetType === 'album'
            ? 'albums'
            : targetType === 'video'
            ? 'videos'
            : targetType === 'podcast'
            ? 'podcasts'
            : targetType === 'podcast_episode'
            ? 'podcast_episodes'
            : 'feedPosts';

        if (alreadyLiked) {
          if (existingUnified.exists()) batch.delete(likeRef);
          if (legacyTrackRef && existingLegacy?.exists()) batch.delete(legacyTrackRef);
          batch.update(doc(db, parentCollection, cleanTargetId), {
            likes: increment(-1),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(
            likeRef,
            cleanObject({
              id: likeId,
              targetType,
              targetId: cleanTargetId,
              userId: firebaseUser.uid,
              title: meta?.title?.slice(0, 190),
              subtitle: meta?.subtitle?.slice(0, 150),
              imageUrl: meta?.imageUrl,
              createdAt: serverTimestamp(),
            })
          );
          batch.update(doc(db, parentCollection, cleanTargetId), {
            likes: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch {
        // Already recorded locally and in server engagement ledger
      }
    }
    likePendingRef.current.delete(lockKey);
    void recordActivityLog({
      actionType: 'like_toggled',
      affectedRecordId: cleanTargetId,
      targetType,
      newValues: { liked: !alreadyLikedLocal },
    });
  };

  const likeTrack = async (trackId: string) => {
    const t = tracks.find((item) => item.id === trackId);
    await toggleLikeItem('song', trackId, {
      title: t?.title,
      subtitle: t?.artistName,
      imageUrl: t?.coverUrl,
    });
  };

  // Combined [Assigned Jingle + Complete Song] download across desktop & Android
  const recordTrackDownload = async (track: MusicTrack) => {
    if (adminSettings.defaultDownloadsEnabled === false || track.downloadPermitted === false) {
      throw new Error('Downloads have been disabled for this release.');
    }

    const sourceUrl = (track.brandedAudioUrl || track.originalAudioUrl || track.audioUrl || '').trim();
    if (!sourceUrl) {
      throw new Error('No downloadable audio source is available for this track yet.');
    }

    triggerAdsterraPopunderOnDownload({
      mediaType: 'song',
      adsterraConfig: adminSettings.adsterraConfig,
      adNetworksConfig: adminSettings.adNetworksConfig,
      legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
      advertisements,
      mediaId: track.id,
      mediaTitle: track.title,
      format: 'mp3',
      logFn: (evt) => {
        void logDownloadEvent(evt);
      },
    });

    const assignedJingleUrl = track.jingleUrl || resolveAssignedJingleForTrack(track)?.url || '';
    const downloadEndpoint = getBrandedDownloadUrl(sourceUrl, track.title, track.artistName, {
      trackId: track.id,
      jingleUrl: assignedJingleUrl,
      coverUrl: track.coverUrl,
      album: track.album,
    });
    setDownloadProgress((prev) => ({ ...prev, [track.id]: 5 }));

    const cleanBaseName = `${track.artistName} - ${track.title}`
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    try {
      const response = await fetch(downloadEndpoint);
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to prepare audio download.');
      }

      const contentType = (response.headers.get('content-type') || 'audio/mpeg').toLowerCase();
      const ext = contentType.includes('wav')
        ? '.wav'
        : contentType.includes('mp4') || contentType.includes('m4a')
          ? '.m4a'
          : contentType.includes('ogg')
            ? '.ogg'
            : '.mp3';

      const contentLength = Number(response.headers.get('content-length') || 0);
      let blob: Blob;

      if (response.body && contentLength > 0) {
        const reader = response.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.length;
            const pct = Math.min(99, Math.max(10, Math.round((received / contentLength) * 100)));
            setDownloadProgress((prev) => ({ ...prev, [track.id]: pct }));
          }
        }
        blob = new Blob(chunks, { type: contentType });
      } else {
        blob = await response.blob();
      }

      setDownloadProgress((prev) => ({ ...prev, [track.id]: 100 }));
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${cleanBaseName}${ext}`;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);

      const nextDownloads = Math.max(0, Number(track.downloads || 0)) + 1;
      setRawPublicTracks((prev) =>
        prev.map((t) => (t.id === track.id ? { ...t, downloads: Math.max(Number(t.downloads || 0) + 1, nextDownloads) } : t))
      );
      setAllTracksAdmin((prev) =>
        prev.map((t) => (t.id === track.id ? { ...t, downloads: Math.max(Number(t.downloads || 0) + 1, nextDownloads) } : t))
      );
      setMyTracks((prev) =>
        prev.map((t) => (t.id === track.id ? { ...t, downloads: Math.max(Number(t.downloads || 0) + 1, nextDownloads) } : t))
      );
      void sendEngagementMetric({
        targetType: 'song',
        targetId: track.id,
        action: 'download',
        baseCount: Number(track.downloads || 0),
      });

      if (auth.currentUser && !FIRESTORE_CATALOG_DISCONNECTED) {
        updateDoc(doc(db, 'musicTracks', track.id), {
          downloads: increment(1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        const dlId = makeId('dl');
        setDoc(doc(db, 'downloadRecords', dlId), {
          id: dlId,
          userId: auth.currentUser.uid,
          trackId: track.id,
          trackTitle: track.title,
          artistName: track.artistName,
          audioUrl: sourceUrl,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    } finally {
      setTimeout(() => {
        setDownloadProgress((prev) => {
          const next = { ...prev };
          delete next[track.id];
          return next;
        });
      }, 1500);
    }
  };

  const openDownloadCenter = (target: DownloadCenterTarget) => {
    setDownloadCenterTarget(target);
  };

  const closeDownloadCenter = () => {
    setDownloadCenterTarget(null);
  };

  const openFacebookShare = (target: FacebookShareTarget) => {
    setFacebookShareTarget(target);
  };

  const closeFacebookShare = () => {
    setFacebookShareTarget(null);
  };

  const buildPublicShareLink = (type: ShareContentType, slugOrId = '') => {
    return buildPublicShareUrl(type, slugOrId);
  };

  const recordCompletedDownloadMetadata = async (payload: {
    mediaId: string;
    mediaType: 'song' | 'video';
    title: string;
    artistName: string;
    audioUrl: string;
    format: DownloadFormatOption;
    fileSize?: number;
    quality?: string;
    jobId?: string;
    expiresAt?: string;
  }) => {
    if (payload.mediaType === 'song' && payload.mediaId) {
      const existing = tracks.find((t) => t.id === payload.mediaId);
      const nextDownloads = Math.max(0, Number(existing?.downloads || 0)) + 1;
      setRawPublicTracks((prev) =>
        prev.map((t) => (t.id === payload.mediaId ? { ...t, downloads: Math.max(Number(t.downloads || 0) + 1, nextDownloads) } : t))
      );
      void sendEngagementMetric({
        targetType: 'song',
        targetId: payload.mediaId,
        action: 'download',
        baseCount: Number(existing?.downloads || 0),
      });
    }
    if (!auth.currentUser || FIRESTORE_CATALOG_DISCONNECTED) return;
    if (payload.mediaType === 'song' && payload.mediaId) {
      updateDoc(doc(db, 'musicTracks', payload.mediaId), {
        downloads: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    const dlId = makeId('dl');
    const recordData: Record<string, unknown> = {
      id: dlId,
      userId: auth.currentUser.uid,
      trackId: payload.mediaId,
      trackTitle: (payload.title || 'Untitled').slice(0, 200),
      artistName: (payload.artistName || 'Zedvevo Artist').slice(0, 120),
      audioUrl: (payload.audioUrl || 'https://zedvevo.xyz').slice(0, 2048),
      format: payload.format,
      itemType: payload.mediaType === 'video' ? 'video' : 'audio',
      status: 'completed',
      createdAt: serverTimestamp(),
    };
    if (typeof payload.fileSize === 'number' && payload.fileSize > 0) {
      recordData.fileSize = Math.round(payload.fileSize);
    }
    if (payload.quality) {
      recordData.quality = payload.quality.slice(0, 80);
    }
    if (payload.jobId) {
      recordData.jobId = payload.jobId.slice(0, 128);
    }
    if (payload.expiresAt) {
      recordData.expiresAt = payload.expiresAt.slice(0, 60);
    }
    await setDoc(doc(db, 'downloadRecords', dlId), recordData).catch(() => {});
  };

  const likeVideo = async (videoId: string) => {
    const v = videos.find((item) => item.id === videoId);
    await toggleLikeItem('video', videoId, {
      title: v?.title,
      subtitle: v?.artistName,
      imageUrl: v?.thumbnailUrl,
    });
  };

  const toggleLikeVideoBookmark = async (target: {
    videoId: string;
    youtubeId?: string;
    title: string;
    artistName: string;
    thumbnailUrl: string;
    zedvevoVideoId?: string;
  }) => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    const cleanVidId = target.videoId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
    const likeId = `${cleanVidId}_${firebaseUser.uid}`;
    const alreadyLiked = likedVideoIds.has(cleanVidId);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      if (alreadyLiked) {
        setLikedVideoBookmarks((prev) => prev.filter((b) => b.videoId !== cleanVidId));
      } else {
        setLikedVideoBookmarks((prev) => [
          {
            id: likeId,
            videoId: cleanVidId,
            userId: firebaseUser.uid,
            youtubeId: target.youtubeId,
            title: target.title.slice(0, 190),
            artistName: target.artistName.slice(0, 110),
            thumbnailUrl: target.thumbnailUrl,
            createdAt: new Date().toISOString(),
          },
          ...prev.filter((b) => b.videoId !== cleanVidId),
        ]);
        setDislikedVideoBookmarks((prev) => prev.filter((b) => b.videoId !== cleanVidId));
      }
      if (target.zedvevoVideoId) {
        await toggleLikeItem('video', target.zedvevoVideoId, {
          title: target.title,
          subtitle: target.artistName,
          imageUrl: target.thumbnailUrl,
        });
      }
      return;
    }
    try {
      if (alreadyLiked) {
        await deleteDoc(doc(db, 'videoLikes', likeId));
      } else {
        await setDoc(
          doc(db, 'videoLikes', likeId),
          cleanObject({
            videoId: cleanVidId,
            userId: firebaseUser.uid,
            youtubeId: target.youtubeId,
            title: target.title.slice(0, 190),
            artistName: target.artistName.slice(0, 110),
            thumbnailUrl: target.thumbnailUrl,
            createdAt: serverTimestamp(),
          })
        );
        // Clear mutual dislike if present
        if (dislikedVideoIds.has(cleanVidId)) {
          await deleteDoc(doc(db, 'videoDislikes', likeId)).catch(() => {});
          if (target.zedvevoVideoId) {
            await updateDoc(doc(db, 'videos', target.zedvevoVideoId), {
              dislikes: increment(-1),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
      }
      if (target.zedvevoVideoId) {
        await toggleLikeItem('video', target.zedvevoVideoId, {
          title: target.title,
          subtitle: target.artistName,
          imageUrl: target.thumbnailUrl,
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `videoLikes/${likeId}`);
    }
  };

  const toggleDislikeVideoBookmark = async (target: {
    videoId: string;
    youtubeId?: string;
    title: string;
    artistName: string;
    thumbnailUrl: string;
    zedvevoVideoId?: string;
  }) => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    const cleanVidId = target.videoId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
    const dislikeId = `${cleanVidId}_${firebaseUser.uid}`;
    const alreadyDisliked = dislikedVideoIds.has(cleanVidId);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      if (alreadyDisliked) {
        setDislikedVideoBookmarks((prev) => prev.filter((b) => b.videoId !== cleanVidId));
      } else {
        setDislikedVideoBookmarks((prev) => [
          {
            id: dislikeId,
            videoId: cleanVidId,
            userId: firebaseUser.uid,
            youtubeId: target.youtubeId,
            title: target.title.slice(0, 190),
            artistName: target.artistName.slice(0, 110),
            thumbnailUrl: target.thumbnailUrl,
            createdAt: new Date().toISOString(),
          },
          ...prev.filter((b) => b.videoId !== cleanVidId),
        ]);
        if (likedVideoIds.has(cleanVidId)) {
          setLikedVideoBookmarks((prev) => prev.filter((b) => b.videoId !== cleanVidId));
          if (target.zedvevoVideoId) {
            await toggleLikeItem('video', target.zedvevoVideoId, {
              title: target.title,
              subtitle: target.artistName,
              imageUrl: target.thumbnailUrl,
            }).catch(() => {});
          }
        }
      }
      return;
    }
    try {
      if (alreadyDisliked) {
        await deleteDoc(doc(db, 'videoDislikes', dislikeId));
        if (target.zedvevoVideoId) {
          await updateDoc(doc(db, 'videos', target.zedvevoVideoId), {
            dislikes: increment(-1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } else {
        await setDoc(
          doc(db, 'videoDislikes', dislikeId),
          cleanObject({
            videoId: cleanVidId,
            userId: firebaseUser.uid,
            youtubeId: target.youtubeId,
            title: target.title.slice(0, 190),
            artistName: target.artistName.slice(0, 110),
            thumbnailUrl: target.thumbnailUrl,
            createdAt: serverTimestamp(),
          })
        );
        if (target.zedvevoVideoId) {
          await updateDoc(doc(db, 'videos', target.zedvevoVideoId), {
            dislikes: increment(1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        if (likedVideoIds.has(cleanVidId)) {
          await deleteDoc(doc(db, 'videoLikes', dislikeId)).catch(() => {});
          if (target.zedvevoVideoId) {
            await toggleLikeItem('video', target.zedvevoVideoId, {
              title: target.title,
              subtitle: target.artistName,
              imageUrl: target.thumbnailUrl,
            }).catch(() => {});
          }
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `videoDislikes/${dislikeId}`);
    }
  };

  const toggleSaveVideoBookmark = async (target: {
    videoId: string;
    youtubeId?: string;
    title: string;
    artistName: string;
    thumbnailUrl: string;
  }) => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    const cleanVidId = target.videoId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
    const saveId = `${cleanVidId}_${firebaseUser.uid}`;
    const alreadySaved = savedVideoIds.has(cleanVidId);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      if (alreadySaved) {
        setSavedVideoBookmarks((prev) => prev.filter((b) => b.videoId !== cleanVidId));
      } else {
        setSavedVideoBookmarks((prev) => [
          {
            id: saveId,
            videoId: cleanVidId,
            userId: firebaseUser.uid,
            youtubeId: target.youtubeId,
            title: target.title.slice(0, 190),
            artistName: target.artistName.slice(0, 110),
            thumbnailUrl: target.thumbnailUrl,
            createdAt: new Date().toISOString(),
          },
          ...prev.filter((b) => b.videoId !== cleanVidId),
        ]);
      }
      return;
    }
    try {
      if (alreadySaved) {
        await deleteDoc(doc(db, 'savedVideos', saveId));
      } else {
        await setDoc(
          doc(db, 'savedVideos', saveId),
          cleanObject({
            videoId: cleanVidId,
            userId: firebaseUser.uid,
            youtubeId: target.youtubeId,
            title: target.title.slice(0, 190),
            artistName: target.artistName.slice(0, 110),
            thumbnailUrl: target.thumbnailUrl,
            createdAt: serverTimestamp(),
          })
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `savedVideos/${saveId}`);
    }
  };

  const updateUserVideoPreferences = async (updates: Partial<UserVideoPreferences>) => {
    const merged: UserVideoPreferences = {
      ...userVideoPreferences,
      ...updates,
      notificationsChannelIds: Array.isArray(updates.notificationsChannelIds)
        ? updates.notificationsChannelIds
        : userVideoPreferences.notificationsChannelIds || [],
    };
    setUserVideoPreferences(merged);
    try {
      localStorage.setItem(VIDEO_PREFS_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage error
    }
    if (!firebaseUser || FIRESTORE_CATALOG_DISCONNECTED) return;
    try {
      await setDoc(
        doc(db, 'userPreferences', firebaseUser.uid),
        cleanObjectDeep({
          uid: firebaseUser.uid,
          autoplay: Boolean(merged.autoplay),
          playbackRate: Number(merged.playbackRate) || 1,
          preferredQuality: merged.preferredQuality || 'auto',
          captionsEnabled: Boolean(merged.captionsEnabled),
          muted: Boolean(merged.muted),
          volume: typeof merged.volume === 'number' ? Math.max(0, Math.min(1, merged.volume)) : 0.85,
          notificationsChannelIds: (merged.notificationsChannelIds || []).slice(0, 100),
          updatedAt: serverTimestamp(),
        })
      );
    } catch {
      // Keep local preference active even if network fails
    }
  };

  const toggleVideoChannelNotification = async (channelKey: string): Promise<boolean> => {
    if (!firebaseUser) {
      openAuthModal('login');
      return false;
    }
    const current = userVideoPreferences.notificationsChannelIds || [];
    const exists = current.includes(channelKey);
    const next = exists ? current.filter((c) => c !== channelKey) : [channelKey, ...current].slice(0, 100);
    await updateUserVideoPreferences({ notificationsChannelIds: next });
    return !exists;
  };

  const downloadVideoMedia = async (params: {
    videoId: string;
    title: string;
    artistName: string;
    fileUrl?: string;
    format: 'mp4' | 'mp3';
    downloadPermitted?: boolean;
    isYouTube?: boolean;
    authorizedUrl?: string;
  }) => {
    if (
      adminSettings.playerDefaultDownloadsEnabled === false ||
      adminSettings.defaultDownloadsEnabled === false ||
      params.downloadPermitted === false
    ) {
      throw new Error('Streaming available – Download not authorized.');
    }

    const candidateFileUrl = params.authorizedUrl || params.fileUrl || '';
    const isAuthorizedLocalFile = candidateFileUrl.startsWith('/uploads/');
    if ((params.isYouTube && !isAuthorizedLocalFile) || !isAuthorizedLocalFile) {
      throw new Error('Streaming available – Download not authorized.');
    }

    triggerAdsterraPopunderOnDownload({
      mediaType: 'video',
      adsterraConfig: adminSettings.adsterraConfig,
      adNetworksConfig: adminSettings.adNetworksConfig,
      legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
      advertisements,
      mediaId: params.videoId,
      mediaTitle: params.title,
      format: params.format,
      logFn: (evt) => {
        void logDownloadEvent(evt);
      },
    });

    const endpoint = getAuthorizedVideoDownloadUrl(
      candidateFileUrl,
      params.format,
      params.title,
      params.artistName
    );
    const progressKey = `${params.videoId}_${params.format}`;
    setDownloadProgress((prev) => ({ ...prev, [progressKey]: 6 }));

    try {
      const response = await fetch(endpoint);
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Streaming available – Download not authorized.');
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      let blob: Blob;
      const mime = params.format === 'mp3' ? 'audio/mpeg' : 'video/mp4';

      if (response.body && contentLength > 0) {
        const reader = response.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.length;
            const pct = Math.min(98, Math.max(10, Math.round((received / contentLength) * 100)));
            setDownloadProgress((prev) => ({ ...prev, [progressKey]: pct }));
          }
        }
        blob = new Blob(chunks, { type: mime });
      } else {
        setDownloadProgress((prev) => ({ ...prev, [progressKey]: 65 }));
        blob = await response.blob();
      }

      setDownloadProgress((prev) => ({ ...prev, [progressKey]: 100 }));
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      const ext = params.format === 'mp3' ? 'mp3' : 'mp4';
      link.download = `${params.title} - ${params.artistName} (Zedvevo).${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);

      if (auth.currentUser && !FIRESTORE_CATALOG_DISCONNECTED) {
        const dlId = makeId('dl');
        setDoc(
          doc(db, 'downloadRecords', dlId),
          cleanObject({
            id: dlId,
            userId: auth.currentUser.uid,
            trackId: params.videoId,
            trackTitle: params.title.slice(0, 180),
            artistName: params.artistName.slice(0, 120),
            audioUrl: candidateFileUrl,
            format: params.format,
            itemType: 'video',
            createdAt: serverTimestamp(),
          })
        ).catch(() => {});

        const notifId = makeId('notif');
        setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: auth.currentUser.uid,
          title: 'Download Complete',
          message: `"${params.title}" (${params.format.toUpperCase()}) finished downloading.`,
          type: 'system',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    } finally {
      setTimeout(() => {
        setDownloadProgress((prev) => {
          const next = { ...prev };
          delete next[progressKey];
          return next;
        });
      }, 1600);
    }
  };

  const recordVideoView = async (videoId: string) => {
    if (!videoId) return;
    const now = Date.now();
    const cooldownKey = 'zedvevo_video_view_cooldown';
    let lastMap: Record<string, number> = {};
    try {
      const raw = localStorage.getItem(cooldownKey);
      if (raw) lastMap = JSON.parse(raw) as Record<string, number>;
    } catch {
      lastMap = {};
    }
    if (now - (lastMap[videoId] || 0) < 10 * 60 * 1000) return;
    lastMap[videoId] = now;
    try {
      localStorage.setItem(cooldownKey, JSON.stringify(lastMap));
    } catch {
      // Ignore storage error
    }
    const existing = rawPublicVideos.find((v) => v.id === videoId);
    const nextViews = Math.max(0, Number(existing?.views || 0)) + 1;
    setRawPublicVideos((prev) =>
      prev.map((v) => (v.id === videoId ? { ...v, views: Math.max(Number(v.views || 0) + 1, nextViews) } : v))
    );
    setMyVideos((prev) =>
      prev.map((v) => (v.id === videoId ? { ...v, views: Math.max(Number(v.views || 0) + 1, nextViews) } : v))
    );
    void sendEngagementMetric({
      targetType: 'video',
      targetId: videoId,
      action: 'view',
      baseCount: Number(existing?.views || 0),
    });
    if (auth.currentUser) {
      void recordActivityLog({
        actionType: 'view_recorded',
        affectedRecordId: videoId,
        targetType: 'video',
        newValues: { views: nextViews },
      });
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        updateDoc(doc(db, 'videos', videoId), {
          views: increment(1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  };

  const likePost = async (postId: string) => {
    const p = feedPosts.find((item) => item.id === postId);
    await toggleLikeItem('feed', postId, {
      title: p?.userName,
      subtitle: p?.content.slice(0, 80),
      imageUrl: p?.userAvatar,
    });
  };

  const likeFacebookPost = async (post: FacebookFeedPost) => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    const cleanTargetId = post.id.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 100);
    const lockKey = `fb_${cleanTargetId}`;
    if (likePendingRef.current.has(lockKey)) return;
    likePendingRef.current.add(lockKey);

    const likeId = `feed_${cleanTargetId}_${firebaseUser.uid}`.slice(0, 155);
    const likeRef = doc(db, 'likes', likeId);
    const engRef = doc(db, 'facebook_post_engagement', cleanTargetId);

    const alreadyLikedLocal = unifiedLikes.some(
      (l) => l.targetType === 'feed' && l.targetId === cleanTargetId
    );
    const delta = alreadyLikedLocal ? -1 : 1;
    setUnifiedLikes((prev) => {
      const next = alreadyLikedLocal
        ? prev.filter((l) => !(l.targetType === 'feed' && l.targetId === cleanTargetId))
        : [
            {
              id: likeId,
              targetType: 'feed',
              targetId: cleanTargetId,
              userId: firebaseUser.uid,
              title: (post.customDisplayName || post.pageName || 'Facebook Page').slice(0, 190),
              subtitle: (post.message || post.story || 'Facebook Page update').slice(0, 150),
              ...(post.thumbnailUrl || post.pagePictureUrl
                ? { imageUrl: post.thumbnailUrl || post.pagePictureUrl }
                : {}),
              createdAt: new Date().toISOString(),
            } satisfies UnifiedLike,
            ...prev.filter((l) => !(l.targetType === 'feed' && l.targetId === cleanTargetId)),
          ];
      writeLocalLikes(firebaseUser.uid, next);
      return next;
    });
    setFbEngagementByPost((prev) => {
      const cur = prev[cleanTargetId] || { likesCount: 0, commentsCount: 0 };
      return {
        ...prev,
        [cleanTargetId]: {
          ...cur,
          likesCount: Math.max(0, cur.likesCount + delta),
        },
      };
    });
    void sendEngagementMetric({
      targetType: 'fb_post',
      targetId: cleanTargetId,
      action: alreadyLikedLocal ? 'unlike' : 'like',
    });

    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      try {
        const [likeSnap, engSnap] = await Promise.all([getDoc(likeRef), getDoc(engRef)]);
        const batch = writeBatch(db);
        if (likeSnap.exists()) {
          batch.delete(likeRef);
          if (engSnap.exists() && Number(engSnap.data()?.likesCount || 0) > 0) {
            batch.update(engRef, {
              likesCount: increment(-1),
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          batch.set(
            likeRef,
            cleanObject({
              id: likeId,
              targetType: 'feed',
              targetId: cleanTargetId,
              userId: firebaseUser.uid,
              title: (post.customDisplayName || post.pageName || 'Facebook Page').slice(0, 190),
              subtitle: (post.message || post.story || 'Facebook Page update').slice(0, 150),
              imageUrl: post.thumbnailUrl || post.pagePictureUrl,
              createdAt: serverTimestamp(),
            })
          );
          if (engSnap.exists()) {
            batch.update(engRef, {
              likesCount: increment(1),
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(engRef, {
              id: cleanTargetId,
              likesCount: 1,
              commentsCount: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      } catch {
        // Already recorded locally and in server engagement ledger
      }
    }
    likePendingRef.current.delete(lockKey);
  };

  const fetchFacebookPostComments = async (postId: string): Promise<FeedComment[]> => {
    const cleanId = postId.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 128);
    const serverComments = await fetchServerComments(cleanId, 'fb_post');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      return serverComments;
    }
    try {
      const q = query(
        collection(db, 'facebook_post_engagement', cleanId, 'comments'),
        where('postId', '==', cleanId),
        limit(60)
      );
      const snap = await getDocs(q);
      const fsComments = snap.docs.map((d) => d.data() as FeedComment);
      return mergeCommentsById(fsComments, serverComments);
    } catch {
      return serverComments;
    }
  };

  const addFacebookPostComment = async (
    postId: string,
    content: string,
    replyTo?: { parentCommentId?: string; replyToUserName?: string; replyToUserId?: string }
  ) => {
    if (!firebaseUser || !currentProfile) {
      openAuthModal('login');
      throw new Error('Sign in required to comment.');
    }
    const cleanId = postId.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 128);
    const trimmed = content.trim();
    if (!trimmed) return;
    const commentId = makeId('fbc');
    const nowIso = new Date().toISOString();
    const commentObj: FeedComment = {
      id: commentId,
      postId: cleanId,
      userId: firebaseUser.uid,
      userName: currentProfile.displayName,
      ...(currentProfile.avatarUrl ? { userAvatar: currentProfile.avatarUrl } : {}),
      content: trimmed.slice(0, 1000),
      ...(replyTo?.parentCommentId ? { parentCommentId: replyTo.parentCommentId } : {}),
      ...(replyTo?.replyToUserName ? { replyToUserName: replyTo.replyToUserName } : {}),
      createdAt: nowIso,
    };
    const curEng = fbEngagementByPost[cleanId] || { likesCount: 0, commentsCount: 0 };
    setFbEngagementByPost((prev) => ({
      ...prev,
      [cleanId]: {
        likesCount: (prev[cleanId]?.likesCount || 0),
        commentsCount: (prev[cleanId]?.commentsCount || 0) + 1,
      },
    }));
    void sendEngagementMetric({
      targetType: 'fb_post',
      targetId: cleanId,
      action: 'comment',
      baseCount: curEng.commentsCount,
      comment: commentObj,
    });
    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      const engRef = doc(db, 'facebook_post_engagement', cleanId);
      try {
        const engSnap = await getDoc(engRef);
        const batch = writeBatch(db);
        if (engSnap.exists()) {
          batch.update(engRef, {
            commentsCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(engRef, {
            id: cleanId,
            likesCount: 0,
            commentsCount: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        batch.set(
          doc(db, 'facebook_post_engagement', cleanId, 'comments', commentId),
          cleanObject({
            ...commentObj,
            createdAt: serverTimestamp(),
          })
        );
        await batch.commit();
      } catch {
        // Already recorded locally and in server engagement ledger
      }
    }
    void recordActivityLog({
      actionType: 'comment_created',
      affectedRecordId: cleanId,
      targetType: 'fb_post',
      newValues: { commentId, content: trimmed.slice(0, 120) },
    });
  };

  // K12 Upload Workflow Records & Mobile Money Checkout Persistence
  const createUploadRecord = async (params: {
    id: string;
    uploadType: 'song' | 'video';
    title: string;
    status: 'draft' | 'awaiting_payment' | 'paid' | 'processing' | 'published' | 'failed';
    feeZmw?: number;
    paymentReference?: string;
    contentId?: string;
    errorMessage?: string;
  }) => {
    if (!firebaseUser) throw new Error('Sign in required.');
    const nowIso = new Date().toISOString();
    const resolvedFeeZmw =
      typeof params.feeZmw === 'number' && Number.isFinite(params.feeZmw)
        ? params.feeZmw
        : getEffectiveUploadFee(adminSettingsRef.current, params.uploadType);
    const recordObj: UploadRecord = {
      id: params.id,
      userId: firebaseUser.uid,
      uploadType: params.uploadType,
      title: params.title.trim().slice(0, 200),
      status: params.status,
      feeZmw: resolvedFeeZmw,
      paymentReference: params.paymentReference,
      contentId: params.contentId,
      errorMessage: params.errorMessage?.slice(0, 480),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setUploadRecords((prev) =>
      prev.some((r) => r.id === params.id)
        ? prev.map((r) => (r.id === params.id ? { ...r, ...recordObj } : r))
        : [recordObj, ...prev]
    );
    if (FIRESTORE_CATALOG_DISCONNECTED) return;
    const docRef = doc(db, 'uploads', params.id);
    const existing = await getDoc(docRef).catch(() => null);
    try {
      if (existing?.exists()) {
        await updateDoc(
          docRef,
          cleanObject({
            title: params.title.trim().slice(0, 200),
            status: params.status,
            paymentReference: params.paymentReference,
            contentId: params.contentId,
            errorMessage: params.errorMessage?.slice(0, 480),
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        await setDoc(
          docRef,
          cleanObject({
            id: params.id,
            userId: firebaseUser.uid,
            uploadType: params.uploadType,
            title: params.title.trim().slice(0, 200),
            status: params.status,
            feeZmw: resolvedFeeZmw,
            paymentReference: params.paymentReference,
            contentId: params.contentId,
            errorMessage: params.errorMessage?.slice(0, 480),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `uploads/${params.id}`);
    }
  };

  const createOrUpdateUploadPayment = async (params: {
    uploadId: string;
    uploadType: 'song' | 'video';
    title?: string;
    paymentMethod: MobileMoneyNetwork;
    phoneNumber: string;
    paymentReference: string;
    providerTransactionId?: string;
    amount?: number;
    status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
    workflowStatus?: 'PENDING_PAYMENT' | 'PAYMENT_FAILED' | 'PAYMENT_SUCCESSFUL' | 'UPLOAD_PROCESSING' | 'UPLOAD_COMPLETED' | 'UPLOAD_FAILED';
    failureReason?: string;
    statusMessage?: string;
    uploadAuthProof?: string;
    verifiedAt?: string;
    contentId?: string;
    uploadProgress?: number;
  }) => {
    if (!firebaseUser) throw new Error('Sign in required.');
    const cleanPayId = params.paymentReference.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
    const nowIso = new Date().toISOString();
    const hadLocal = uploadPayments.some((p) => p.id === cleanPayId);
    const effectiveStatus = params.status === 'paid' && !params.uploadAuthProof ? 'pending' : params.status;
    const derivedWorkflowStatus =
      params.workflowStatus ||
      (effectiveStatus === 'paid'
        ? 'PAYMENT_SUCCESSFUL'
        : effectiveStatus === 'pending'
          ? 'PENDING_PAYMENT'
          : 'PAYMENT_FAILED');
    const resolvedAmountZmw =
      typeof params.amount === 'number' && Number.isFinite(params.amount)
        ? params.amount
        : getEffectiveUploadFee(adminSettingsRef.current, params.uploadType);
    const payObj: UploadPayment = {
      id: cleanPayId,
      paymentReference: params.paymentReference,
      providerTransactionId: params.providerTransactionId,
      userId: firebaseUser.uid,
      userEmail: firebaseUser.email || '',
      uploadId: params.uploadId,
      uploadType: params.uploadType,
      title: params.title?.trim().slice(0, 200),
      amount: resolvedAmountZmw,
      currency: 'ZMW',
      paymentMethod: params.paymentMethod,
      phoneNumber: params.phoneNumber.trim(),
      status: effectiveStatus,
      workflowStatus: derivedWorkflowStatus,
      failureReason: params.failureReason?.slice(0, 480),
      statusMessage: params.statusMessage?.slice(0, 480),
      uploadAuthProof: params.uploadAuthProof,
      contentId: params.contentId,
      uploadProgress: params.uploadProgress,
      verifiedAt: params.verifiedAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setUploadPayments((prev) =>
      prev.some((p) => p.id === cleanPayId)
        ? prev.map((p) => (p.id === cleanPayId ? { ...p, ...payObj } : p))
        : [payObj, ...prev]
    );
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      void recordActivityLog({
        actionType: hadLocal ? 'payment_status_updated' : 'payment_created',
        affectedRecordId: cleanPayId,
        targetType: 'upload_payment',
        newValues: { uploadId: params.uploadId, status: params.status, paymentMethod: params.paymentMethod },
      });
      return;
    }
    const payRef = doc(db, 'upload_payments', cleanPayId);
    const existing = await getDoc(payRef).catch(() => null);
    try {
      if (existing?.exists()) {
        await updateDoc(
          payRef,
          cleanObject({
            status: params.status,
            providerTransactionId: params.providerTransactionId,
            statusMessage: params.statusMessage?.slice(0, 480),
            uploadAuthProof: params.uploadAuthProof,
            verifiedAt: params.verifiedAt,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        await setDoc(
          payRef,
          cleanObject({
            id: cleanPayId,
            paymentReference: params.paymentReference,
            providerTransactionId: params.providerTransactionId,
            userId: firebaseUser.uid,
            userEmail: firebaseUser.email || '',
            uploadId: params.uploadId,
            uploadType: params.uploadType,
            title: params.title?.trim().slice(0, 200),
            amount: resolvedAmountZmw,
            currency: 'ZMW',
            paymentMethod: params.paymentMethod,
            phoneNumber: params.phoneNumber.trim(),
            status: params.status === 'paid' && !params.uploadAuthProof ? 'pending' : params.status,
            statusMessage: params.statusMessage?.slice(0, 480),
            uploadAuthProof: params.uploadAuthProof,
            verifiedAt: params.verifiedAt,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `upload_payments/${cleanPayId}`);
    }
    void recordActivityLog({
      actionType: existing?.exists() ? 'payment_status_updated' : 'payment_created',
      affectedRecordId: cleanPayId,
      targetType: 'upload_payment',
      newValues: { uploadId: params.uploadId, status: params.status, paymentMethod: params.paymentMethod },
    });
  };

  const saveUploadProcessingJob = async (params: {
    id: string;
    uploadId: string;
    uploadType: 'song' | 'video';
    title?: string;
    paymentReference?: string;
    status: 'queued' | 'processing' | 'completed' | 'failed';
    message?: string;
  }) => {
    if (!firebaseUser) throw new Error('Sign in required.');
    const nowIso = new Date().toISOString();
    setUploadProcessingJobs((prev) => {
      const nextJob: UploadProcessingJob = {
        id: params.id,
        userId: firebaseUser.uid,
        uploadId: params.uploadId,
        uploadType: params.uploadType,
        title: params.title?.trim().slice(0, 200),
        paymentReference: params.paymentReference,
        status: params.status,
        message: params.message?.slice(0, 480),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      return prev.some((j) => j.id === params.id)
        ? prev.map((j) => (j.id === params.id ? { ...j, ...nextJob } : j))
        : [nextJob, ...prev];
    });
    if (FIRESTORE_CATALOG_DISCONNECTED) return;
    const jobRef = doc(db, 'upload_processing_jobs', params.id);
    const existing = await getDoc(jobRef).catch(() => null);
    try {
      if (existing?.exists()) {
        await updateDoc(
          jobRef,
          cleanObject({
            status: params.status,
            message: params.message?.slice(0, 480),
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        await setDoc(
          jobRef,
          cleanObject({
            id: params.id,
            userId: firebaseUser.uid,
            uploadId: params.uploadId,
            uploadType: params.uploadType,
            title: params.title?.trim().slice(0, 200),
            paymentReference: params.paymentReference,
            status: params.status,
            message: params.message?.slice(0, 480),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `upload_processing_jobs/${params.id}`);
    }
  };

  // Legacy Financial & Centralized Video Publishing
  const initiateLipilaPayment = async (params: {
    type: 'subscription' | 'song_publish';
    trackId?: string;
    method: string;
    phoneNumber: string;
  }) => {
    if (!firebaseUser) throw new Error('Sign in required.');
    const token = await firebaseUser.getIdToken();
    const amount = 12;
    const paymentId = makeId('pay');

    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      await setDoc(
        doc(db, 'payments', paymentId),
        cleanObject({
          id: paymentId,
          userId: firebaseUser.uid,
          type: 'song_publish',
          trackId: params.trackId,
          amount,
          currency: 'ZMW',
          method: params.method,
          accountRef: params.phoneNumber.trim(),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    const res = await fetch('/api/payments/lipila/initiate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        uploadId: params.trackId || paymentId,
        uploadType: 'song',
        network: params.method,
        phoneNumber: params.phoneNumber,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Payment initiation failed.');
    }
    void recordActivityLog({
      actionType: 'payment_created',
      affectedRecordId: paymentId,
      targetType: 'payment',
      newValues: { status: data.status || 'pending', method: params.method, amount },
    });
    return {
      status: data.status || 'pending',
      message: data.merchantInstructions || 'Mobile Money payment initiated with Lipila.',
    };
  };

  const requestWithdrawal = async (
    amount: number,
    method: 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Kwacha' | 'Bank Transfer',
    accountDetails: string
  ) => {
    if (!firebaseUser || !currentProfile) throw new Error('Sign in required.');
    const id = makeId('wd');
    const nowIso = new Date().toISOString();
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const wd: WithdrawalRequest = {
        id,
        artistId: firebaseUser.uid,
        artistName: currentProfile.displayName,
        amount,
        currency: 'ZMW',
        method,
        accountDetails: accountDetails.trim(),
        status: 'pending',
        createdAt: nowIso as unknown as WithdrawalRequest['createdAt'],
      };
      setWithdrawals((prev) => [wd, ...prev]);
      void recordActivityLog({
        actionType: 'payment_created',
        affectedRecordId: id,
        targetType: 'withdrawal',
        newValues: { amount, method, status: 'pending' },
      });
      return;
    }
    try {
      await setDoc(doc(db, 'withdrawals', id), {
        id,
        artistId: firebaseUser.uid,
        artistName: currentProfile.displayName,
        amount,
        currency: 'ZMW',
        method,
        accountDetails: accountDetails.trim(),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `withdrawals/${id}`);
    }
  };

  const recordVideoWatch = (
    target:
      | { kind: 'zedvevo'; id: string; progressSec?: number }
      | { kind: 'youtube'; video: YouTubeChannelVideo; progressSec?: number }
  ) => {
    if (target.kind === 'zedvevo') {
      const vid = videos.find((v) => v.id === target.id);
      if (!vid) return;
      const guestEntry: WatchHistoryEntry = {
        id: `wh_guest_${vid.id}`,
        userId: auth.currentUser?.uid || 'guest',
        videoId: vid.id,
        youtubeId: vid.youtubeId,
        title: vid.title.slice(0, 190),
        artistName: vid.artistName.slice(0, 110),
        thumbnailUrl: vid.thumbnailUrl,
        duration: vid.duration,
        progressSec: target.progressSec,
        views: vid.views,
        watchedAt: Date.now(),
      };
      if (!auth.currentUser || FIRESTORE_CATALOG_DISCONNECTED) {
        setWatchHistory((prev) => {
          const next = [guestEntry, ...prev.filter((item) => item.videoId !== vid.id)].slice(0, 35);
          try {
            localStorage.setItem(GUEST_WATCH_HISTORY_KEY, JSON.stringify(next));
          } catch {
            // Ignore
          }
          return next;
        });
      } else {
        const whId = `wh_${auth.currentUser.uid}_${vid.id}`.slice(0, 128);
        setDoc(
          doc(db, 'watchHistory', whId),
          cleanObject({
            id: whId,
            userId: auth.currentUser.uid,
            videoId: vid.id,
            youtubeId: vid.youtubeId,
            title: vid.title.slice(0, 190),
            artistName: vid.artistName.slice(0, 110),
            thumbnailUrl: vid.thumbnailUrl,
            duration: vid.duration,
            progressSec: target.progressSec,
            views: vid.views,
            watchedAt: serverTimestamp(),
          })
        ).catch(() => {});
      }
      if (vid.youtubeId) {
        saveRecentYtRecs(Array.from(new Set([vid.youtubeId, ...readRecentYtRecs()])));
      }
    } else {
      const yt = target.video;
      const cleanYt = `yt_${yt.youtubeId}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 60);
      const guestEntry: WatchHistoryEntry = {
        id: `wh_guest_${cleanYt}`,
        userId: auth.currentUser?.uid || 'guest',
        videoId: cleanYt,
        youtubeId: yt.youtubeId,
        title: yt.title.slice(0, 190),
        artistName: yt.channelTitle.slice(0, 110),
        thumbnailUrl: yt.thumbnailUrl,
        duration: yt.duration,
        progressSec: target.progressSec,
        views: yt.viewCount,
        watchedAt: Date.now(),
      };
      if (!auth.currentUser || FIRESTORE_CATALOG_DISCONNECTED) {
        setWatchHistory((prev) => {
          const next = [guestEntry, ...prev.filter((item) => item.youtubeId !== yt.youtubeId)].slice(0, 35);
          try {
            localStorage.setItem(GUEST_WATCH_HISTORY_KEY, JSON.stringify(next));
          } catch {
            // Ignore
          }
          return next;
        });
      } else {
        const whId = `wh_${auth.currentUser.uid}_${cleanYt}`.slice(0, 128);
        setDoc(
          doc(db, 'watchHistory', whId),
          cleanObject({
            id: whId,
            userId: auth.currentUser.uid,
            videoId: cleanYt,
            youtubeId: yt.youtubeId,
            title: yt.title.slice(0, 190),
            artistName: yt.channelTitle.slice(0, 110),
            thumbnailUrl: yt.thumbnailUrl,
            duration: yt.duration,
            progressSec: target.progressSec,
            views: yt.viewCount,
            watchedAt: serverTimestamp(),
          })
        ).catch(() => {});
      }
      saveRecentYtRecs(Array.from(new Set([yt.youtubeId, ...readRecentYtRecs()])));
    }
  };

  const openVideoInPlayer = (
    target: { kind: 'zedvevo'; id: string } | { kind: 'youtube'; video: YouTubeChannelVideo } | null
  ) => {
    setSelectedPlayVideo(target);
    if (!target) return;

    triggerAdsterraPopunderOnVideoSection({
      adsterraConfig: adminSettings.adsterraConfig,
      adNetworksConfig: adminSettings.adNetworksConfig,
      legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
      advertisements,
      mediaId: target.kind === 'zedvevo' ? target.id : target.video.youtubeId,
      mediaTitle: target.kind === 'zedvevo' ? 'Zedvevo Video' : target.video.title,
    });

    if (audioRef.current && isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    }

    if (target.kind === 'zedvevo') {
      recordVideoView(target.id);
    }
    recordVideoWatch(target);
  };

  const clearSelectedPlayVideo = () => {
    setSelectedPlayVideo(null);
  };

  const lookupYouTubeVideo = async (input: string) => {
    const activeUser = auth.currentUser;
    if (!activeUser) throw new Error('Sign in required.');
    const idToken = await activeUser.getIdToken();
    const res = await fetch('/api/youtube/lookup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ input }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not find video details.');
    }
    return data as {
      youtubeId: string;
      title: string;
      description: string;
      channelTitle: string;
      thumbnailUrl: string;
      duration: string;
      viewCount: number;
    };
  };

  // Centralized Artist/Creator Video Publishing to Official @ZedvevoVideos Channel
  const uploadToCentralZedvevo = async (params: {
    file: File;
    thumbnailFile?: File | null;
    title: string;
    artistName?: string;
    description: string;
    privacyStatus: 'public' | 'unlisted' | 'private';
    category: 'music' | 'interview' | 'documentary' | 'short' | 'live';
    customThumbnailUrl?: string;
    duration?: string;
    uploadAuthToken?: string;
    onProgress?: (percent: number) => void;
  }) => {
    if (!firebaseUser || !currentProfile) {
      throw new Error('Sign in required before uploading videos.');
    }
    const resolvedCentralArtistName = (params.artistName || '').trim().slice(0, 120) || currentProfile.displayName;

    const fileHash = await computeFileSha256(params.file);
    const existingHashes = Array.from(
      new Set([
        ...videos.map((v) => v.fileHash).filter((h): h is string => Boolean(h)),
        ...youtubeUploadJobs.filter((j) => j.status === 'completed').map((j) => j.fileHash).filter((h): h is string => Boolean(h)),
      ])
    );

    if (existingHashes.includes(fileHash)) {
      throw new Error('Duplicate video detected. This exact video file has already been published to Zedvevo.');
    }

    const jobId = makeId('ytjob');
    const nowStartIso = new Date().toISOString();
    setYoutubeUploadJobs((prev) => [
      {
        id: jobId,
        artistId: firebaseUser.uid,
        artistName: resolvedCentralArtistName,
        title: params.title.trim(),
        description: params.description.trim(),
        privacyStatus: params.privacyStatus,
        category: params.category,
        channelHandle: '@ZedvevoVideos',
        thumbnailUrl: params.customThumbnailUrl,
        fileHash,
        status: 'uploading',
        progress: 5,
        createdAt: nowStartIso,
      },
      ...prev,
    ]);
    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      await setDoc(
        doc(db, 'youtube_upload_jobs', jobId),
        cleanObject({
          id: jobId,
          artistId: firebaseUser.uid,
          artistName: currentProfile.displayName,
          title: params.title.trim(),
          description: params.description.trim(),
          privacyStatus: params.privacyStatus,
          category: params.category,
          channelHandle: '@ZedvevoVideos',
          thumbnailUrl: params.customThumbnailUrl,
          fileHash,
          status: 'uploading',
          progress: 5,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    try {
      const result = await uploadVideoToOfficialZedvevo({
        file: params.file,
        thumbnailFile: params.thumbnailFile,
        thumbnailUrl: params.customThumbnailUrl,
        category: params.category,
        title: params.title,
        description: params.description,
        privacyStatus: params.privacyStatus,
        existingHashes,
        uploadAuthToken: params.uploadAuthToken,
        adminDirect: isAdmin && !params.uploadAuthToken,
        onProgress: (pct) => {
          if (params.onProgress) params.onProgress(pct);
          if ((pct === 50 || pct === 90) && !FIRESTORE_CATALOG_DISCONNECTED) {
            updateDoc(doc(db, 'youtube_upload_jobs', jobId), {
              progress: pct,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        },
      });

      const rawFinalThumbnail = params.customThumbnailUrl || result.thumbnailUrl;
      const processedYtThumb = await processMediaThumbnailApi({
        mediaType: 'video',
        sourceImageUrl: rawFinalThumbnail,
        youtubeId: result.youtubeId,
        title: result.title || params.title,
        artistName: currentProfile.displayName,
        genre: params.category,
      }).catch(() => null);
      const finalThumbnail = processedYtThumb?.thumbnailUrl || rawFinalThumbnail;

      setYoutubeUploadJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: 'completed',
                progress: 100,
                youtubeId: result.youtubeId,
                thumbnailUrl: finalThumbnail,
                publishedAt: result.publishedAt,
              }
            : j
        )
      );
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        await updateDoc(
          doc(db, 'youtube_upload_jobs', jobId),
          cleanObject({
            status: 'completed',
            progress: 100,
            youtubeId: result.youtubeId,
            thumbnailUrl: finalThumbnail,
            channelHandle: result.channelHandle || '@ZedvevoVideos',
            publishedAt: result.publishedAt,
            updatedAt: serverTimestamp(),
          })
        );
      }

      const histId = makeId('ythist');
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        await setDoc(
          doc(db, 'youtube_upload_history', histId),
          cleanObject({
            id: histId,
            jobId,
            artistId: firebaseUser.uid,
            artistName: currentProfile.displayName,
            title: result.title || params.title.trim(),
            youtubeId: result.youtubeId,
            channelHandle: result.channelHandle || '@ZedvevoVideos',
            fileHash: result.fileHash || fileHash,
            status: 'completed',
            publishedAt: result.publishedAt,
            createdAt: serverTimestamp(),
          })
        );
      }

      if (params.privacyStatus !== 'private') {
        await uploadVideoRecord({
          title: result.title || params.title,
          artistName: resolvedCentralArtistName,
          thumbnailUrl: finalThumbnail,
          ogImageUrl: processedYtThumb?.ogImageUrl,
          mobileThumbnailUrl: processedYtThumb?.mobileThumbnailUrl,
          thumbnailVariants: processedYtThumb?.thumbnailVariants,
          youtubeId: result.youtubeId,
          sourceType: 'youtube',
          category: params.category,
          duration: params.duration,
          description: params.description,
          channelName: 'Zedvevo Videos',
          fileHash: result.fileHash || fileHash,
          uploadAuthToken: params.uploadAuthToken,
        });
      }

      const notifId = makeId('notif');
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: firebaseUser.uid,
          title: 'Video Published to Zedvevo',
          message: `"${params.title.trim()}" is now live in Zedvevo Videos.`,
          type: 'video_upload',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      fetchOfficialChannelVideos().catch(() => {});
      return {
        youtubeId: result.youtubeId,
        title: result.title,
        thumbnailUrl: finalThumbnail,
        privacyStatus: result.privacyStatus,
      };
    } catch (err) {
      const centralErr = err instanceof CentralUploadError ? err : null;
      const errMsg = err instanceof Error ? err.message : 'Central video publishing failed.';

      setYoutubeUploadJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: 'failed',
                progress: 0,
                retryFileUrl: centralErr?.retryFileUrl,
                errorMessage: errMsg.slice(0, 480),
              }
            : j
        )
      );
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        await updateDoc(
          doc(db, 'youtube_upload_jobs', jobId),
          cleanObject({
            status: 'failed',
            progress: 0,
            retryFileUrl: centralErr?.retryFileUrl,
            errorMessage: errMsg.slice(0, 480),
            updatedAt: serverTimestamp(),
          })
        ).catch(() => {});

        const histId = makeId('ythist');
        await setDoc(
          doc(db, 'youtube_upload_history', histId),
          cleanObject({
            id: histId,
            jobId,
            artistId: firebaseUser.uid,
            artistName: currentProfile.displayName,
            title: params.title.trim(),
            channelHandle: '@ZedvevoVideos',
            fileHash,
            status: 'failed',
            errorMessage: errMsg.slice(0, 480),
            createdAt: serverTimestamp(),
          })
        ).catch(() => {});
      }

      if (centralErr?.retryFileUrl && params.privacyStatus !== 'private') {
        const processedDirectThumb = await processMediaThumbnailApi({
          mediaType: 'video',
          sourceImageUrl: params.customThumbnailUrl,
          sourceVideoUrl: centralErr.retryFileUrl,
          title: params.title.trim(),
          artistName: resolvedCentralArtistName,
          genre: params.category,
        }).catch(() => null);
        const fallbackThumb = processedDirectThumb?.thumbnailUrl || params.customThumbnailUrl || '';
        const directVideoId = await uploadVideoRecord({
          title: params.title.trim(),
          artistName: resolvedCentralArtistName,
          thumbnailUrl: fallbackThumb || '/assets/zedvevo-og.png',
          ogImageUrl: processedDirectThumb?.ogImageUrl,
          mobileThumbnailUrl: processedDirectThumb?.mobileThumbnailUrl,
          thumbnailVariants: processedDirectThumb?.thumbnailVariants,
          videoUrl: centralErr.retryFileUrl,
          sourceType: 'device',
          category: params.category,
          duration: params.duration,
          description: params.description,
          channelName: 'Zedvevo Videos',
          fileHash,
          uploadAuthToken: params.uploadAuthToken,
        });

        if (!FIRESTORE_CATALOG_DISCONNECTED) {
          const notifId = makeId('notif');
          setDoc(doc(db, 'notifications', notifId), {
            id: notifId,
            userId: firebaseUser.uid,
            title: 'Video Live on Zedvevo',
            message: `"${params.title.trim()}" is live in Zedvevo Videos while queued for @ZedvevoVideos YouTube sync.`,
            type: 'video_upload',
            read: false,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }

        return {
          youtubeId: '',
          videoId: directVideoId,
          videoUrl: centralErr.retryFileUrl,
          title: params.title.trim(),
          thumbnailUrl: fallbackThumb || '/assets/zedvevo-og.png',
          privacyStatus: params.privacyStatus,
          publishedAsDirectStream: true,
          youtubePendingNote: errMsg,
        };
      }

      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        const notifId = makeId('notif');
        setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: firebaseUser.uid,
          title: 'Video Upload Needs Attention',
          message: `"${params.title.trim()}" could not finish publishing and was queued for retry.`,
          type: 'video_upload',
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      throw err;
    }
  };

  const markNotificationRead = async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    if (FIRESTORE_CATALOG_DISCONNECTED) return;
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
    }
  };

  const markAllNotificationsRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (FIRESTORE_CATALOG_DISCONNECTED) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { read: true });
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'notifications');
    }
  };

  // Advertisement Impressions & Clicks
  const recordAdImpression = async (ad: AdvertisementItem) => {
    if (adImpressionRecordedSessionRef.current.has(ad.id)) return;
    adImpressionRecordedSessionRef.current.add(ad.id);

    try {
      sessionStorage.setItem(`zedvevo_ad_last_${ad.id}`, String(Date.now()));
      const prevCount = Number(sessionStorage.getItem(`zedvevo_ad_cnt_${ad.id}`) || '0');
      sessionStorage.setItem(`zedvevo_ad_cnt_${ad.id}`, String(prevCount + 1));
    } catch {
      // Ignore storage errors
    }

    if (!auth.currentUser || FIRESTORE_CATALOG_DISCONNECTED) return;
    updateDoc(doc(db, 'advertisements', ad.id), {
      impressions: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    const evId = makeId('adev');
    setDoc(
      doc(db, 'advertisement_analytics', evId),
      cleanObject({
        id: evId,
        adId: ad.id,
        adTitle: ad.title,
        placement: ad.placement,
        eventType: 'impression',
        userId: auth.currentUser.uid,
        createdAt: serverTimestamp(),
      })
    ).catch(() => {});
  };

  const recordAdClick = async (ad: AdvertisementItem) => {
    if (!auth.currentUser || FIRESTORE_CATALOG_DISCONNECTED) return;
    updateDoc(doc(db, 'advertisements', ad.id), {
      clicks: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    const evId = makeId('adev');
    setDoc(
      doc(db, 'advertisement_analytics', evId),
      cleanObject({
        id: evId,
        adId: ad.id,
        adTitle: ad.title,
        placement: ad.placement,
        eventType: 'click',
        userId: auth.currentUser.uid,
        createdAt: serverTimestamp(),
      })
    ).catch(() => {});
  };

  // Admin Actions & Audit Logs
  const logAdminAction = async (action: string, targetType: string, targetId?: string, details?: string) => {
    if (!firebaseUser || !isAdmin) return;
    const id = makeId('log');
    const localLog: AdminLog = {
      id,
      adminId: firebaseUser.uid,
      adminEmail: firebaseUser.email || 'admin',
      action,
      targetType,
      targetId,
      details,
      createdAt: new Date().toISOString(),
    };
    setAdminLogs((prev) => [localLog, ...prev.filter((l) => l.id !== id)].slice(0, 200));
    const mirroredActivity: ActivityLog = {
      id: `act_${id}`,
      userId: firebaseUser.uid,
      adminId: firebaseUser.uid,
      adminEmail: firebaseUser.email || 'admin',
      actionType: 'admin_settings_updated',
      targetType,
      affectedRecordId: targetId || id,
      details: `${action}${details ? ` · ${details}` : ''}`,
      timestamp: typeof localLog.createdAt === 'string' ? localLog.createdAt : new Date().toISOString(),
    };
    setActivityLogs((prev) => [mirroredActivity, ...prev.filter((a) => a.id !== mirroredActivity.id)].slice(0, 400));
    // Persist durably in Supabase via server audit-log endpoint (always runs even when Firestore catalog is disconnected)
    void recordAdminLogToServer({ action, targetType, targetId, details }).catch(() => {});
    if (FIRESTORE_CATALOG_DISCONNECTED) return;
    const payload = cleanObject({
      id,
      adminId: firebaseUser.uid,
      adminEmail: firebaseUser.email || 'admin',
      action,
      targetType,
      targetId,
      details,
      createdAt: serverTimestamp(),
    });
    setDoc(doc(db, 'adminLogs', id), payload).catch(() => {});
    setDoc(doc(db, 'admin_audit_logs', id), payload).catch(() => {});
  };

  const requestAdminYouTubeOAuthToken = async (clientId: string): Promise<string | null> => {
    if (typeof window === 'undefined' || !clientId) return null;
    type GisOAuth2 = {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (resp: { access_token?: string; error?: string; error_description?: string }) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => { requestAccessToken: (overrideConfig?: { prompt?: string }) => void };
    };
    const getGis = () =>
      (window as unknown as { google?: { accounts?: { oauth2?: GisOAuth2 } } }).google?.accounts?.oauth2;

    if (!getGis()) {
      await new Promise<void>((resolve, reject) => {
        const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
        if (existing) {
          existing.addEventListener('load', () => resolve(), { once: true });
          existing.addEventListener('error', () => reject(new Error('GIS load failed')), { once: true });
          setTimeout(() => resolve(), 1200);
          return;
        }
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Failed to load Google Identity Services'));
        document.head.appendChild(script);
      });
    }

    const oauth2 = getGis();
    if (!oauth2) return null;

    return new Promise<string>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload',
        prompt: 'select_account consent',
        callback: (resp) => {
          if (resp?.access_token) {
            resolve(resp.access_token);
          } else {
            const rawErr = resp?.error_description || resp?.error || 'Google did not grant YouTube OAuth permission.';
            const origin = window.location.origin;
            if (/origin_mismatch|redirect_uri_mismatch/i.test(rawErr)) {
              reject(
                new Error(
                  `Google OAuth origin mismatch: add "${origin}", "https://www.zedvevo.xyz", and "https://zedvevo.xyz" under Authorized JavaScript origins in Google Cloud Console, then wait a few minutes and retry.`
                )
              );
            } else {
              reject(new Error(rawErr));
            }
          }
        },
        error_callback: (err) => {
          const rawErr = err?.message || err?.type || 'YouTube OAuth popup was closed or blocked.';
          const origin = window.location.origin;
          if (/origin_mismatch/i.test(rawErr)) {
            reject(
              new Error(
                `Google OAuth origin mismatch: add "${origin}", "https://www.zedvevo.xyz", and "https://zedvevo.xyz" under Authorized JavaScript origins in Google Cloud Console.`
              )
            );
          } else if (err?.type === 'popup_closed') {
            reject(
              new Error(
                `YouTube OAuth popup closed. If Google showed "Error 400: origin_mismatch", add "${origin}" and "https://www.zedvevo.xyz" to Authorized JavaScript origins in Google Cloud Console.`
              )
            );
          } else {
            reject(new Error(rawErr));
          }
        },
      });
      client.requestAccessToken({ prompt: 'select_account consent' });
    });
  };

  const adminConnectOfficialYouTube = async (): Promise<OfficialYouTubeStatus> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    let ytAccessToken: string | undefined;

    let gisError: Error | null = null;
    try {
      const ytCfg = await fetchAdminYouTubeConfig().catch(() => null);
      const effectiveClientId =
        ytCfg?.oauthClientId ||
        adminSettings.officialYouTubeStatus?.oauthClientId ||
        DEFAULT_YOUTUBE_OAUTH_CLIENT_ID;
      if (effectiveClientId) {
        const gisToken = await requestAdminYouTubeOAuthToken(effectiveClientId);
        if (gisToken) {
          ytAccessToken = gisToken;
        }
      }
    } catch (gisErr) {
      gisError = gisErr instanceof Error ? gisErr : new Error(String(gisErr || 'YouTube OAuth failed.'));
    }

    // Automatically fall back to Firebase GoogleAuthProvider popup (often already authorized for www.zedvevo.xyz)
    if (!ytAccessToken) {
      try {
        const ytProvider = new GoogleAuthProvider();
        ytProvider.addScope('https://www.googleapis.com/auth/youtube.readonly');
        ytProvider.addScope('https://www.googleapis.com/auth/youtube.upload');
        ytProvider.setCustomParameters({ prompt: 'select_account consent' });

        const result = await signInWithPopup(auth, ytProvider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        ytAccessToken = credential?.accessToken;
      } catch (fbErr) {
        if (gisError) {
          throw gisError;
        }
        throw fbErr;
      }
    }

    if (!ytAccessToken) {
      throw gisError || new Error('Google did not grant YouTube OAuth access permission.');
    }

    const verifiedStatus = await authorizeOfficialYouTubeChannel(ytAccessToken);
    setOfficialYouTubeStatus(verifiedStatus);

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      await adminSaveSettings({
        officialYouTubeStatus: {
          connected: verifiedStatus.connected,
          channelVerified: verifiedStatus.channelVerified,
          channelId: verifiedStatus.channelId,
          channelHandle: verifiedStatus.channelHandle,
          channelTitle: verifiedStatus.channelTitle,
          verifiedAt: verifiedStatus.verifiedAt,
        },
      }).catch(() => {});
    } else {
      await setDoc(
        doc(db, 'adminSettings', 'global'),
        {
          songPublishFeeZmw: adminSettings.songPublishFeeZmw,
          annualPlanFeeZmw: adminSettings.annualPlanFeeZmw,
          platformCommissionPct: adminSettings.platformCommissionPct,
          officialYouTubeStatus: {
            connected: verifiedStatus.connected,
            channelVerified: verifiedStatus.channelVerified,
            channelId: verifiedStatus.channelId,
            channelHandle: verifiedStatus.channelHandle,
            channelTitle: verifiedStatus.channelTitle,
            verifiedAt: verifiedStatus.verifiedAt,
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    await fetchOfficialChannelVideos();
    logAdminAction('Verified Official @ZedvevoVideos Channel', 'youtube_official', verifiedStatus.channelId);
    return verifiedStatus;
  };

  const adminDisconnectOfficialYouTube = async () => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    await disconnectOfficialYouTube();
    const disconnectedStatus: OfficialYouTubeStatus = {
      connected: false,
      channelVerified: false,
      channelHandle: '@ZedvevoVideos',
      channelTitle: 'Zedvevo Videos',
    };
    setOfficialYouTubeStatus(disconnectedStatus);
    await adminSaveSettings({ officialYouTubeStatus: disconnectedStatus }).catch(() => {});
    logAdminAction('Disconnected Official @ZedvevoVideos Channel', 'youtube_official', '@ZedvevoVideos');
  };

  const adminRetryYouTubeJob = async (job: YouTubeUploadJob) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    if (!job.retryFileUrl) {
      throw new Error('This failed job does not have a cached retry video file on the server.');
    }
    const result = await retryOfficialYouTubeUpload({
      retryFileUrl: job.retryFileUrl,
      thumbnailUrl: job.thumbnailUrl,
      title: job.title,
      description: job.description || '',
      privacyStatus: job.privacyStatus || 'public',
      fileHash: job.fileHash,
    });

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nowIso = new Date().toISOString();
      setYoutubeUploadJobs((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {
                ...j,
                status: 'completed',
                progress: 100,
                youtubeId: result.youtubeId,
                thumbnailUrl: result.thumbnailUrl,
                channelHandle: result.channelHandle || '@ZedvevoVideos',
                publishedAt: result.publishedAt,
                errorMessage: '',
                retryFileUrl: '',
              }
            : j
        )
      );
      if ((job.privacyStatus || 'public') !== 'private') {
        const existingVideo = videos.find(
          (v) =>
            (job.fileHash && v.fileHash === job.fileHash) ||
            (job.retryFileUrl && v.videoUrl === job.retryFileUrl)
        );
        if (existingVideo) {
          const bestThumb =
            existingVideo.thumbnailUrl && existingVideo.thumbnailUrl !== '/assets/zedvevo-logo.svg'
              ? existingVideo.thumbnailUrl
              : result.thumbnailUrl;
          const updatedVid: VideoItem = {
            ...existingVideo,
            youtubeId: result.youtubeId,
            sourceType: 'youtube',
            thumbnailUrl: bestThumb,
            channelName: 'Zedvevo Videos',
            isPublished: true,
            updatedAt: nowIso as unknown as VideoItem['updatedAt'],
          };
          setRawPublicVideos((prev) => prev.map((v) => (v.id === existingVideo.id ? updatedVid : v)));
          await pushCollectionsToSupabase({
            videos: [{ ...(updatedVid as unknown as Record<string, unknown>), id: existingVideo.id }],
          });
        } else {
          const vidId = makeId('video');
          const newVid: VideoItem = {
            id: vidId,
            slug: makeContentSlug(result.title || job.title, vidId),
            title: result.title || job.title,
            artistId: job.artistId,
            artistName: job.artistName,
            channelName: 'Zedvevo Videos',
            thumbnailUrl: result.thumbnailUrl,
            youtubeId: result.youtubeId,
            sourceType: 'youtube',
            category: job.category || 'music',
            description: job.description,
            releaseDate: new Date().toISOString().split('T')[0],
            views: 0,
            likes: 0,
            commentsCount: 0,
            isPublished: true,
            fileHash: job.fileHash,
            createdAt: nowIso as unknown as VideoItem['createdAt'],
            updatedAt: nowIso as unknown as VideoItem['updatedAt'],
          };
          setRawPublicVideos((prev) => [newVid, ...prev]);
          await pushCollectionsToSupabase({
            videos: [{ ...(newVid as unknown as Record<string, unknown>), id: vidId }],
          });
        }
      }
      fetchOfficialChannelVideos().catch(() => {});
      logAdminAction('Retried Central YouTube Upload Job', 'youtube_upload_job', job.id, result.youtubeId);
      return;
    }

    await updateDoc(
      doc(db, 'youtube_upload_jobs', job.id),
      cleanObject({
        status: 'completed',
        progress: 100,
        youtubeId: result.youtubeId,
        thumbnailUrl: result.thumbnailUrl,
        channelHandle: result.channelHandle || '@ZedvevoVideos',
        publishedAt: result.publishedAt,
        errorMessage: '',
        retryFileUrl: '',
        updatedAt: serverTimestamp(),
      })
    );

    const histId = makeId('ythist');
    await setDoc(
      doc(db, 'youtube_upload_history', histId),
      cleanObject({
        id: histId,
        jobId: job.id,
        artistId: job.artistId,
        artistName: job.artistName,
        title: result.title || job.title,
        youtubeId: result.youtubeId,
        channelHandle: result.channelHandle || '@ZedvevoVideos',
        fileHash: job.fileHash,
        status: 'completed',
        publishedAt: result.publishedAt,
        createdAt: serverTimestamp(),
      })
    );

    if ((job.privacyStatus || 'public') !== 'private') {
      const existingVideo = videos.find(
        (v) =>
          (job.fileHash && v.fileHash === job.fileHash) ||
          (job.retryFileUrl && v.videoUrl === job.retryFileUrl)
      );
      if (existingVideo) {
        const bestThumb =
          existingVideo.thumbnailUrl && existingVideo.thumbnailUrl !== '/assets/zedvevo-logo.svg'
            ? existingVideo.thumbnailUrl
            : result.thumbnailUrl;
        await updateDoc(
          doc(db, 'videos', existingVideo.id),
          cleanObject({
            youtubeId: result.youtubeId,
            sourceType: 'youtube',
            thumbnailUrl: bestThumb,
            channelName: 'Zedvevo Videos',
            isPublished: true,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        const vidId = makeId('video');
        await setDoc(
          doc(db, 'videos', vidId),
          cleanObject({
            id: vidId,
            slug: makeContentSlug(result.title || job.title, vidId),
            title: result.title || job.title,
            artistId: job.artistId,
            artistName: job.artistName,
            channelName: 'Zedvevo Videos',
            thumbnailUrl: result.thumbnailUrl,
            youtubeId: result.youtubeId,
            sourceType: 'youtube',
            category: job.category || 'music',
            description: job.description,
            releaseDate: new Date().toISOString().split('T')[0],
            views: 0,
            likes: 0,
            commentsCount: 0,
            isPublished: true,
            fileHash: job.fileHash,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    fetchOfficialChannelVideos().catch(() => {});
    logAdminAction('Retried Central YouTube Upload Job', 'youtube_upload_job', job.id, result.youtubeId);
  };

  const refreshAdminDashboardData = async () => {
    const activeUser = auth.currentUser || firebaseUser;
    if (!activeUser || !isAdmin) return;
    void refreshSiteMetrics(true);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      if (!headers.Authorization) return;
      const res = await fetch('/api/admin/dashboard-data', {
        headers,
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        source?: string;
        users?: UserPrivate[];
        profiles?: PublicProfile[];
        artistProfiles?: ArtistProfile[];
        tracks?: MusicTrack[];
        albums?: AlbumItem[];
        playlists?: PlaylistItem[];
        videos?: VideoItem[];
        payments?: Record<string, unknown>[];
        uploads?: UploadRecord[];
        reports?: ContentReport[];
        adminLogs?: AdminLog[];
        activityLogs?: ActivityLog[];
      } | null;
      if (!res.ok || !json?.ok) return;

      const authoritativeSupabase = json.source === 'supabase' || FIRESTORE_CATALOG_DISCONNECTED;
      if (Array.isArray(json.users)) setAllUsers(json.users);
      if (Array.isArray(json.profiles)) {
        if (json.profiles.length > 0 || authoritativeSupabase) {
          setProfiles((prev) => {
            const map = new Map(prev.map((p) => [p.uid, p]));
            for (const p of json.profiles!) {
              if (!p?.uid) continue;
              const existing = map.get(p.uid);
              const exAvatar = typeof existing?.avatarUrl === 'string' ? existing.avatarUrl.trim() : '';
              const incAvatar = typeof p.avatarUrl === 'string' ? p.avatarUrl.trim() : '';
              const exCover = typeof existing?.coverUrl === 'string' ? existing.coverUrl.trim() : '';
              const incCover = typeof p.coverUrl === 'string' ? p.coverUrl.trim() : '';
              map.set(p.uid, {
                ...(existing || {}),
                ...p,
                ...(exAvatar && !incAvatar ? { avatarUrl: exAvatar } : {}),
                ...(exCover && !incCover ? { coverUrl: exCover } : {}),
              });
            }
            return Array.from(map.values());
          });
        }
      }
      if (Array.isArray(json.artistProfiles)) {
        if (json.artistProfiles.length > 0 || authoritativeSupabase) {
          setArtistProfiles((prev) => {
            const map = new Map(prev.map((a) => [a.uid, a]));
            for (const a of json.artistProfiles!) {
              if (!a?.uid) continue;
              const existing = map.get(a.uid);
              const exAvatar = typeof existing?.avatarUrl === 'string' ? existing.avatarUrl.trim() : '';
              const incAvatar = typeof a.avatarUrl === 'string' ? a.avatarUrl.trim() : '';
              map.set(a.uid, {
                ...(existing || {}),
                ...a,
                ...(exAvatar && !incAvatar ? { avatarUrl: exAvatar } : {}),
              });
            }
            return Array.from(map.values());
          });
        }
      }
      if (Array.isArray(json.tracks)) {
        if (authoritativeSupabase) {
          setAllTracksAdmin(json.tracks);
          setRawPublicTracks(json.tracks);
        } else if (json.tracks.length > 0) {
          setAllTracksAdmin(json.tracks);
          setRawPublicTracks((prev) => {
            const map = new Map(prev.map((t) => [t.id, t]));
            for (const t of json.tracks!) if (t?.id) map.set(t.id, t);
            return Array.from(map.values());
          });
        }
      }
      if (Array.isArray(json.albums)) {
        if (authoritativeSupabase) {
          setRawPublicAlbums(json.albums);
        } else if (json.albums.length > 0) {
          setRawPublicAlbums((prev) => {
            const map = new Map(prev.map((a) => [a.id, a]));
            for (const a of json.albums!) if (a?.id) map.set(a.id, a);
            return Array.from(map.values());
          });
        }
      }
      if (Array.isArray(json.playlists)) {
        if (authoritativeSupabase) {
          setRawPublicPlaylists(json.playlists);
        } else if (json.playlists.length > 0) {
          setRawPublicPlaylists((prev) => {
            const map = new Map(prev.map((p) => [p.id, p]));
            for (const p of json.playlists!) if (p?.id) map.set(p.id, p);
            return Array.from(map.values());
          });
        }
      }
      if (Array.isArray(json.videos)) {
        if (authoritativeSupabase) {
          setRawPublicVideos(json.videos);
        } else if (json.videos.length > 0) {
          setRawPublicVideos((prev) => {
            const map = new Map(prev.map((v) => [v.id, v]));
            for (const v of json.videos!) if (v?.id) map.set(v.id, v);
            return Array.from(map.values());
          });
        }
      }
      if (Array.isArray(json.uploads)) setUploadRecords(json.uploads);
      if (Array.isArray(json.payments)) {
        const mappedPayments: PaymentRecord[] = [];
        const mappedUploadPayments: UploadPayment[] = [];
        for (const p of json.payments) {
          const id = String(p.id || p.paymentReference || '');
          if (!id) continue;
          const rawStatus = String(p.status || 'pending');
          mappedPayments.push({
            id,
            userId: String(p.userId || ''),
            type: p.type === 'subscription' ? 'subscription' : 'song_publish',
            trackId: typeof p.trackId === 'string' ? p.trackId : undefined,
            amount: Number(p.amount ?? 0),
            currency: String(p.currency || 'ZMW'),
            method: String(p.paymentMethod || p.method || 'Mobile Money'),
            accountRef: String(p.phoneNumber || p.accountRef || ''),
            gatewayRef: typeof p.gatewayRef === 'string' ? p.gatewayRef : typeof p.providerTransactionId === 'string' ? p.providerTransactionId : undefined,
            status: rawStatus === 'paid' || rawStatus === 'verified' ? 'verified' : rawStatus === 'refunded' ? 'refunded' : rawStatus === 'pending' ? 'pending' : 'failed',
            createdAt: (p.createdAt || new Date().toISOString()) as PaymentRecord['createdAt'],
          });
          if (
            p.type !== 'contribution' &&
            p.uploadType !== 'contribution' &&
            (p.uploadId || p.paymentReference || p.uploadType || p.paymentMethod)
          ) {
            const effectiveRawStatus = typeof p.rawStatus === 'string' && p.rawStatus ? p.rawStatus : rawStatus;
            mappedUploadPayments.push({
              id,
              paymentReference: String(p.paymentReference || id),
              providerTransactionId: typeof p.providerTransactionId === 'string' ? p.providerTransactionId : undefined,
              userId: String(p.userId || ''),
              userEmail: typeof p.userEmail === 'string' ? p.userEmail : undefined,
              uploadId: String(p.uploadId || p.trackId || id),
              uploadType: p.uploadType === 'video' ? 'video' : 'song',
              title: typeof p.title === 'string' ? p.title : undefined,
              amount: Number(p.amount ?? 0),
              currency: String(p.currency || 'ZMW') as UploadPayment['currency'],
              paymentMethod: (String(p.paymentMethod || p.method || 'MTN Mobile Money') as MobileMoneyNetwork),
              phoneNumber: String(p.phoneNumber || p.accountRef || ''),
              status: (effectiveRawStatus === 'verified' ? 'paid' : effectiveRawStatus) as UploadPayment['status'],
              statusMessage: typeof p.statusMessage === 'string' ? p.statusMessage : undefined,
              createdAt: p.createdAt as UploadPayment['createdAt'],
              updatedAt: p.updatedAt as UploadPayment['updatedAt'],
              verifiedAt: typeof p.verifiedAt === 'string' ? p.verifiedAt : undefined,
            });
          }
        }
        setPayments(mappedPayments);
        setUploadPayments(mappedUploadPayments);
      }
      if (Array.isArray(json.reports)) setReports(json.reports);
      if (Array.isArray(json.adminLogs)) setAdminLogs(json.adminLogs);
      if (Array.isArray(json.activityLogs)) setActivityLogs(json.activityLogs);
    } catch {
      // Best-effort live admin sync
    }
  };

  useEffect(() => {
    if (firebaseUser?.uid && isAdmin) {
      void refreshAdminDashboardData();
    }
  }, [firebaseUser?.uid, isAdmin]);

  const adminUpdateUserAccount = async (
    uid: string,
    payload: Omit<Partial<PublicProfile>, 'role'> & {
      role?: UserRole;
      email?: string;
      isSubscribed?: boolean;
      suspended?: boolean;
      propagateArtistName?: boolean;
      isAdmin?: boolean;
    }
  ) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const headers = await getSupabaseSyncAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      user?: UserPrivate;
      profile?: PublicProfile;
      artistProfile?: ArtistProfile | null;
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error || 'Could not save user account changes in database.');
    }
    if (json.user) {
      setAllUsers((prev) =>
        prev.some((u) => u.uid === uid) ? prev.map((u) => (u.uid === uid ? json.user! : u)) : [json.user!, ...prev]
      );
    }
    if (json.profile) {
      setProfiles((prev) =>
        prev.some((p) => p.uid === uid)
          ? prev.map((p) => {
              if (p.uid !== uid) return p;
              const keepAvatar =
                typeof payload.avatarUrl !== 'string' && p.avatarUrl?.trim() && !json.profile!.avatarUrl?.trim()
                  ? p.avatarUrl.trim()
                  : json.profile!.avatarUrl;
              const keepCover =
                typeof payload.coverUrl !== 'string' && p.coverUrl?.trim() && !json.profile!.coverUrl?.trim()
                  ? p.coverUrl.trim()
                  : json.profile!.coverUrl;
              return {
                ...p,
                ...json.profile!,
                ...(keepAvatar ? { avatarUrl: keepAvatar } : {}),
                ...(keepCover ? { coverUrl: keepCover } : {}),
              };
            })
          : [json.profile!, ...prev]
      );
      if (firebaseUser.uid === uid) {
        setCurrentProfile((prev) => {
          const keepAvatar =
            typeof payload.avatarUrl !== 'string' && prev?.avatarUrl?.trim() && !json.profile!.avatarUrl?.trim()
              ? prev.avatarUrl.trim()
              : json.profile!.avatarUrl;
          return {
            ...(prev || {}),
            ...json.profile!,
            ...(keepAvatar ? { avatarUrl: keepAvatar } : {}),
          };
        });
      }
    }
    if (json.artistProfile) {
      setArtistProfiles((prev) =>
        prev.some((a) => a.uid === uid)
          ? prev.map((a) => {
              if (a.uid !== uid) return a;
              const keepAvatar =
                typeof payload.avatarUrl !== 'string' && a.avatarUrl?.trim() && !json.artistProfile!.avatarUrl?.trim()
                  ? a.avatarUrl.trim()
                  : json.artistProfile!.avatarUrl;
              return {
                ...a,
                ...json.artistProfile!,
                ...(keepAvatar ? { avatarUrl: keepAvatar } : {}),
              };
            })
          : [json.artistProfile!, ...prev]
      );
    }
    if (payload.propagateArtistName && json.profile?.displayName) {
      const nextName = json.profile.displayName;
      setRawPublicTracks((prev) => prev.map((t) => (t.artistId === uid ? { ...t, artistName: nextName } : t)));
      setAllTracksAdmin((prev) => prev.map((t) => (t.artistId === uid ? { ...t, artistName: nextName } : t)));
      setMyTracks((prev) => prev.map((t) => (t.artistId === uid ? { ...t, artistName: nextName } : t)));
      setRawPublicAlbums((prev) => prev.map((a) => (a.artistId === uid ? { ...a, artistName: nextName } : a)));
      setRawPublicVideos((prev) => prev.map((v) => (v.artistId === uid ? { ...v, artistName: nextName } : v)));
    }
    logAdminAction('Updated User Account', 'user', uid, payload.role ? `role=${payload.role}` : payload.displayName);
    void refreshAdminDashboardData().catch(() => {});
  };

  const adminUpdateSongFull = async (
    trackId: string,
    payload: Partial<MusicTrack> & { cleanupReplacedMedia?: boolean }
  ): Promise<MusicTrack> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const headers = await getSupabaseSyncAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`/api/admin/songs/${encodeURIComponent(trackId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; track?: MusicTrack };
    if (!res.ok || !json.ok || !json.track) {
      throw new Error(json.error || 'Could not update song in database.');
    }
    const updated = json.track;
    setRawPublicTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
    setAllTracksAdmin((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
    setMyTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
    setCurrentTrack((prev) => (prev && prev.id === trackId ? updated : prev));
    setQueue((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
    setWeeklyTopSongsStored((prev) =>
      prev.map((w) =>
        w.trackId === trackId
          ? {
              ...w,
              title: updated.title,
              artistName: updated.artistName,
              artistId: updated.artistId,
              coverUrl: updated.coverUrl || w.coverUrl,
            }
          : w
      )
    );
    setFeedPosts((prev) =>
      prev.map((p) =>
        (p as unknown as { trackId?: string; mediaId?: string }).trackId === trackId ||
        (p as unknown as { trackId?: string; mediaId?: string }).mediaId === trackId
          ? ({
              ...p,
              title: updated.title,
              artistName: updated.artistName,
              ...(updated.coverUrl ? { coverUrl: updated.coverUrl, imageUrl: updated.coverUrl } : {}),
            } as FeedPost)
          : p
      )
    );
    void registerShareMetadata({
      type: 'song',
      id: trackId,
      slug: updated.slug || makeContentSlug(updated.title, trackId),
      title: `${updated.title} — ${updated.artistName}`,
      description: updated.description || updated.seoDescription || '',
      imageUrl: updated.ogImageUrl || updated.coverUrl,
      ogImageUrl: updated.ogImageUrl || updated.coverUrl,
      mobileThumbnailUrl: updated.mobileThumbnailUrl || updated.coverUrl,
      imageAlt: updated.imageAlt,
      seoTitle: updated.seoTitle,
      seoDescription: updated.seoDescription,
      genre: updated.genre,
      duration: updated.duration,
      releaseDate: updated.releaseDate,
      plays: updated.plays,
      likes: updated.likes,
      authorName: updated.artistName,
      isPublished: updated.isPublished,
    });
    void purgeStaleBrowserCaches(true);
    broadcastLiveDataSync('song-saved');
    logAdminAction('Edited Song Metadata & Media', 'musicTrack', trackId, updated.title);
    void refreshAdminDashboardData().catch(() => {});
    return updated;
  };

  const adminUpdateVideoFull = async (videoId: string, payload: Partial<VideoItem>): Promise<VideoItem> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const headers = await getSupabaseSyncAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`/api/admin/videos/${encodeURIComponent(videoId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; video?: VideoItem };
    if (!res.ok || !json.ok || !json.video) {
      throw new Error(json.error || 'Could not update video in database.');
    }
    const updated = json.video;
    setRawPublicVideos((prev) => prev.map((v) => (v.id === videoId ? updated : v)));
    setMyVideos((prev) => prev.map((v) => (v.id === videoId ? updated : v)));
    logAdminAction('Edited Video Details', 'video', videoId, updated.title);
    void refreshAdminDashboardData().catch(() => {});
    return updated;
  };

  const adminToggleTrackPublished = async (trackId: string, isPublished: boolean) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = [...allTracksAdmin, ...rawPublicTracks, ...myTracks].find((t) => t.id === trackId);
      if (!existing) throw new Error('Track not found.');
      const nextTrack = { ...existing, isPublished, updatedAt: new Date().toISOString() };
      const res = await pushCollectionsToSupabase({
        music_tracks: [{ ...(nextTrack as unknown as Record<string, unknown>), id: trackId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update track publish status in Supabase.');
      setRawPublicTracks((prev) => prev.map((t) => (t.id === trackId ? (nextTrack as MusicTrack) : t)));
      setAllTracksAdmin((prev) => prev.map((t) => (t.id === trackId ? (nextTrack as MusicTrack) : t)));
      setMyTracks((prev) => prev.map((t) => (t.id === trackId ? (nextTrack as MusicTrack) : t)));
      logAdminAction(isPublished ? 'Published Track' : 'Unpublished Track', 'musicTrack', trackId);
      return;
    }
    try {
      await updateDoc(doc(db, 'musicTracks', trackId), { isPublished, updatedAt: serverTimestamp() });
      logAdminAction(isPublished ? 'Published Track' : 'Unpublished Track', 'musicTrack', trackId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `musicTracks/${trackId}`);
    }
  };

  const adminSetTrackFlags = async (
    trackId: string,
    flags: Partial<Pick<MusicTrack, 'featured' | 'editorsPick' | 'exclusive' | 'downloadPermitted' | 'isPublished'>>
  ) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = [...allTracksAdmin, ...rawPublicTracks, ...myTracks].find((t) => t.id === trackId);
      if (!existing) throw new Error('Track not found.');
      const nextTrack = { ...existing, ...flags, updatedAt: new Date().toISOString() };
      const res = await pushCollectionsToSupabase({
        music_tracks: [{ ...(nextTrack as unknown as Record<string, unknown>), id: trackId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update track flags in Supabase.');
      setRawPublicTracks((prev) => prev.map((t) => (t.id === trackId ? (nextTrack as MusicTrack) : t)));
      setAllTracksAdmin((prev) => prev.map((t) => (t.id === trackId ? (nextTrack as MusicTrack) : t)));
      setMyTracks((prev) => prev.map((t) => (t.id === trackId ? (nextTrack as MusicTrack) : t)));
      logAdminAction('Updated Track Flags', 'musicTrack', trackId, JSON.stringify(flags));
      return;
    }
    try {
      await updateDoc(doc(db, 'musicTracks', trackId), { ...flags, updatedAt: serverTimestamp() });
      logAdminAction('Updated Track Flags', 'musicTrack', trackId, JSON.stringify(flags));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `musicTracks/${trackId}`);
    }
  };

  const adminSetVideoFlags = async (
    videoId: string,
    flags: Partial<Pick<VideoItem, 'featured' | 'recommended' | 'isPublished' | 'downloadPermitted'>>
  ) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = [...rawPublicVideos, ...myVideos].find((v) => v.id === videoId);
      if (!existing) throw new Error('Video not found.');
      const nextVideo = { ...existing, ...flags, updatedAt: new Date().toISOString() };
      const res = await pushCollectionsToSupabase({
        videos: [{ ...(nextVideo as unknown as Record<string, unknown>), id: videoId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update video flags in Supabase.');
      setRawPublicVideos((prev) => prev.map((v) => (v.id === videoId ? (nextVideo as VideoItem) : v)));
      setMyVideos((prev) => prev.map((v) => (v.id === videoId ? (nextVideo as VideoItem) : v)));
      logAdminAction('Updated Video Flags', 'video', videoId, JSON.stringify(flags));
      return;
    }
    try {
      await updateDoc(doc(db, 'videos', videoId), { ...flags, updatedAt: serverTimestamp() });
      logAdminAction('Updated Video Flags', 'video', videoId, JSON.stringify(flags));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `videos/${videoId}`);
    }
  };

  const adminSetAlbumFeatured = async (albumId: string, featured: boolean) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = [...rawPublicAlbums, ...myAlbums].find((a) => a.id === albumId);
      if (!existing) throw new Error('Album not found.');
      const nextAlbum = { ...existing, featured, updatedAt: new Date().toISOString() };
      const res = await pushCollectionsToSupabase({
        albums: [{ ...(nextAlbum as unknown as Record<string, unknown>), id: albumId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update album featured status in Supabase.');
      setRawPublicAlbums((prev) => prev.map((a) => (a.id === albumId ? (nextAlbum as AlbumItem) : a)));
      setMyAlbums((prev) => prev.map((a) => (a.id === albumId ? (nextAlbum as AlbumItem) : a)));
      logAdminAction(featured ? 'Featured Album' : 'Unfeatured Album', 'album', albumId);
      return;
    }
    try {
      await updateDoc(doc(db, 'albums', albumId), { featured, updatedAt: serverTimestamp() });
      logAdminAction(featured ? 'Featured Album' : 'Unfeatured Album', 'album', albumId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `albums/${albumId}`);
    }
  };

  const adminSetPlaylistEditorial = async (playlistId: string, isEditorial: boolean) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = [...rawPublicPlaylists, ...myPlaylists].find((p) => p.id === playlistId);
      if (!existing) throw new Error('Playlist not found.');
      const nextPlaylist = { ...existing, isEditorial, updatedAt: new Date().toISOString() };
      const res = await pushCollectionsToSupabase({
        playlists: [{ ...(nextPlaylist as unknown as Record<string, unknown>), id: playlistId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update editorial playlist status in Supabase.');
      setRawPublicPlaylists((prev) => prev.map((p) => (p.id === playlistId ? (nextPlaylist as PlaylistItem) : p)));
      setMyPlaylists((prev) => prev.map((p) => (p.id === playlistId ? (nextPlaylist as PlaylistItem) : p)));
      logAdminAction(isEditorial ? 'Set Editorial Playlist' : 'Removed Editorial Playlist', 'playlist', playlistId);
      return;
    }
    try {
      await updateDoc(doc(db, 'playlists', playlistId), { isEditorial, updatedAt: serverTimestamp() });
      logAdminAction(isEditorial ? 'Set Editorial Playlist' : 'Removed Editorial Playlist', 'playlist', playlistId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `playlists/${playlistId}`);
    }
  };

  const adminDeleteContent = async (
    collectionName: 'musicTracks' | 'videos' | 'feedPosts' | 'albums' | 'playlists',
    id: string
  ) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    if (collectionName === 'musicTracks') {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch(`/api/admin/songs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to permanently delete song from database.');
      }
      setRawPublicTracks((prev) => prev.filter((x) => x.id !== id));
      setAllTracksAdmin((prev) => prev.filter((x) => x.id !== id));
      setMyTracks((prev) => prev.filter((x) => x.id !== id));
      setQueue((prev) => prev.filter((x) => x.id !== id));
      if (currentTrackRef.current?.id === id) {
        closePlayer();
        setCurrentTrack(null);
      }
      setRawPublicAlbums((prev) => prev.map((a) => (a.trackIds?.includes(id) ? { ...a, trackIds: a.trackIds.filter((tid) => tid !== id) } : a)));
      setMyAlbums((prev) => prev.map((a) => (a.trackIds?.includes(id) ? { ...a, trackIds: a.trackIds.filter((tid) => tid !== id) } : a)));
      setRawPublicPlaylists((prev) => prev.map((p) => (p.trackIds?.includes(id) ? { ...p, trackIds: p.trackIds.filter((tid) => tid !== id) } : p)));
      setMyPlaylists((prev) => prev.map((p) => (p.trackIds?.includes(id) ? { ...p, trackIds: p.trackIds.filter((tid) => tid !== id) } : p)));
      setWeeklyTopSongsStored((prev) => prev.filter((w) => w.trackId !== id));
      logAdminAction('Permanently Deleted Song & Media', 'musicTracks', id);
      void refreshAdminDashboardData().catch(() => {});
      return;
    }

    try {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        await deleteDoc(doc(db, collectionName, id));
      }
      const delRes = await mirrorDeleteToSupabase(FIRESTORE_TO_SUPABASE_TABLE[collectionName], id);
      if (FIRESTORE_CATALOG_DISCONNECTED && !delRes.ok) {
        throw new Error(delRes.error || `Failed to permanently delete ${collectionName} record from Supabase.`);
      }
      if (collectionName === 'videos') {
        setRawPublicVideos((prev) => prev.filter((x) => x.id !== id));
        setMyVideos((prev) => prev.filter((x) => x.id !== id));
      } else if (collectionName === 'feedPosts') {
        setFeedPosts((prev) => prev.filter((x) => x.id !== id));
      } else if (collectionName === 'albums') {
        setRawPublicAlbums((prev) => prev.filter((x) => x.id !== id));
        setMyAlbums((prev) => prev.filter((x) => x.id !== id));
      } else if (collectionName === 'playlists') {
        setRawPublicPlaylists((prev) => prev.filter((x) => x.id !== id));
        setMyPlaylists((prev) => prev.filter((x) => x.id !== id));
      }
      logAdminAction(`Deleted ${collectionName} Item`, collectionName, id);
      await recordActivityLog({
        actionType: 'admin_content_deleted',
        affectedRecordId: id,
        targetType: collectionName,
        details: `Deleted ${collectionName} record ${id}`,
      });
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.DELETE, `${collectionName}/${id}`);
      } else {
        throw error;
      }
    }
  };

  const adminVerifyArtist = async (uid: string, verified: boolean) => {
    try {
      const nowIso = new Date().toISOString();
      const pubRec = profiles.find((p) => p.uid === uid);
      const userRec = allUsers.find((u) => u.uid === uid);
      const artRec = artistProfiles.find((a) => a.uid === uid);
      const nextPub: PublicProfile = pubRec
        ? { ...pubRec, verified }
        : {
            uid,
            displayName: userRec?.displayName || artRec?.artistName || 'Zedvevo Member',
            role: userRec?.role || 'artist',
            verified,
            followersCount: artRec?.followersCount ?? 0,
            followingCount: artRec?.followingCount ?? 0,
          };
      setProfiles((prev) =>
        prev.some((p) => p.uid === uid) ? prev.map((p) => (p.uid === uid ? nextPub : p)) : [nextPub, ...prev]
      );
      if (artRec) {
        setArtistProfiles((prev) => prev.map((a) => (a.uid === uid ? { ...a, verified } : a)));
      }
      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const res = await pushCollectionsToSupabase({
          public_profiles: [{ ...(nextPub as unknown as Record<string, unknown>), id: uid, uid, updatedAt: nowIso }],
          ...(artRec
            ? {
                artist_profiles: [
                  { ...(artRec as unknown as Record<string, unknown>), id: uid, uid, verified, updatedAt: nowIso },
                ],
              }
            : {}),
        });
        if (!res.ok) throw new Error(res.error || 'Could not update verification in Supabase.');
      } else if (pubRec) {
        await updateDoc(doc(db, 'publicProfiles', uid), { verified, updatedAt: serverTimestamp() });
      } else {
        await setDoc(doc(db, 'publicProfiles', uid), {
          ...nextPub,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      logAdminAction(verified ? 'Verified Creator' : 'Unverified Creator', 'user', uid);
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
      } else {
        throw error;
      }
    }
  };

  const adminSetProfileFeatured = async (uid: string, featured: boolean) => {
    try {
      const nowIso = new Date().toISOString();
      const pubRec = profiles.find((p) => p.uid === uid);
      const userRec = allUsers.find((u) => u.uid === uid);
      const artRec = artistProfiles.find((a) => a.uid === uid);
      const nextPub: PublicProfile = pubRec
        ? { ...pubRec, featured }
        : {
            uid,
            displayName: userRec?.displayName || artRec?.artistName || 'Zedvevo Member',
            role: userRec?.role || 'artist',
            verified: artRec?.verified ?? false,
            featured,
            followersCount: artRec?.followersCount ?? 0,
            followingCount: artRec?.followingCount ?? 0,
          };
      setProfiles((prev) =>
        prev.some((p) => p.uid === uid) ? prev.map((p) => (p.uid === uid ? nextPub : p)) : [nextPub, ...prev]
      );
      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const res = await pushCollectionsToSupabase({
          public_profiles: [{ ...(nextPub as unknown as Record<string, unknown>), id: uid, uid, updatedAt: nowIso }],
        });
        if (!res.ok) throw new Error(res.error || 'Could not update featured state in Supabase.');
      } else if (pubRec) {
        await updateDoc(doc(db, 'publicProfiles', uid), { featured, updatedAt: serverTimestamp() });
      } else {
        await setDoc(doc(db, 'publicProfiles', uid), {
          ...nextPub,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      logAdminAction(featured ? 'Featured Creator' : 'Unfeatured Creator', 'user', uid);
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
      } else {
        throw error;
      }
    }
  };

  const adminUpdateProfileMedia = async (uid: string, media: { avatarUrl?: string; coverUrl?: string }) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    try {
      const nowIso = new Date().toISOString();
      const pubRec = profiles.find((p) => p.uid === uid);
      const userRec = allUsers.find((u) => u.uid === uid);
      const artRec = artistProfiles.find((a) => a.uid === uid);
      const avatarPatch = typeof media.avatarUrl === 'string' ? media.avatarUrl.trim() : undefined;
      const coverPatch = typeof media.coverUrl === 'string' ? media.coverUrl.trim() : undefined;

      const prevProfiles = profiles;
      const prevArtistProfiles = artistProfiles;
      const effectiveAvatar =
        avatarPatch !== undefined
          ? avatarPatch
          : (pubRec?.avatarUrl || artRec?.avatarUrl || '').trim() || undefined;
      const effectiveCover =
        coverPatch !== undefined ? coverPatch : (pubRec?.coverUrl || '').trim() || undefined;

      const nextPub: PublicProfile = pubRec
        ? {
            ...pubRec,
            ...(effectiveAvatar !== undefined ? { avatarUrl: effectiveAvatar } : {}),
            ...(effectiveCover !== undefined ? { coverUrl: effectiveCover } : {}),
          }
        : {
            uid,
            displayName: userRec?.displayName || artRec?.artistName || 'Zedvevo Member',
            role: userRec?.role || 'artist',
            verified: artRec?.verified ?? false,
            followersCount: artRec?.followersCount ?? 0,
            followingCount: artRec?.followingCount ?? 0,
            ...(effectiveAvatar !== undefined ? { avatarUrl: effectiveAvatar } : {}),
            ...(effectiveCover !== undefined ? { coverUrl: effectiveCover } : {}),
          };

      const isCreatorRole = ['artist', 'creator', 'label', 'influencer'].includes(String(nextPub.role || ''));
      const nextArt =
        effectiveAvatar !== undefined && (artRec || isCreatorRole)
          ? artRec
            ? { ...artRec, avatarUrl: effectiveAvatar }
            : {
                uid,
                artistName: nextPub.displayName,
                genre: nextPub.genre || 'Music',
                country: nextPub.country || 'Zambia',
                city: nextPub.city || 'Lusaka',
                bio: nextPub.bio || '',
                avatarUrl: effectiveAvatar,
                verified: nextPub.verified,
                followersCount: nextPub.followersCount,
                followingCount: nextPub.followingCount,
              }
          : artRec;

      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const res = await pushCollectionsToSupabase({
          public_profiles: [{ ...(nextPub as unknown as Record<string, unknown>), id: uid, uid, updatedAt: nowIso }],
          ...(nextArt
            ? { artist_profiles: [{ ...(nextArt as unknown as Record<string, unknown>), id: uid, uid, updatedAt: nowIso }] }
            : {}),
        });
        if (!res.ok) {
          setProfiles(prevProfiles);
          setArtistProfiles(prevArtistProfiles);
          throw new Error(res.error || 'Could not save artist media to Supabase.');
        }
        lastRemoteSupabaseTsRef.current = Date.now();
        setProfiles((prev) =>
          prev.some((p) => p.uid === uid) ? prev.map((p) => (p.uid === uid ? nextPub : p)) : [nextPub, ...prev]
        );
        if (nextArt) {
          setArtistProfiles((prev) =>
            prev.some((a) => a.uid === uid) ? prev.map((a) => (a.uid === uid ? nextArt : a)) : [nextArt, ...prev]
          );
        }
      } else {
        setProfiles((prev) =>
          prev.some((p) => p.uid === uid) ? prev.map((p) => (p.uid === uid ? nextPub : p)) : [nextPub, ...prev]
        );
        if (nextArt) {
          setArtistProfiles((prev) =>
            prev.some((a) => a.uid === uid) ? prev.map((a) => (a.uid === uid ? nextArt : a)) : [nextArt, ...prev]
          );
        }
        const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (avatarPatch !== undefined) updates.avatarUrl = avatarPatch;
        if (coverPatch !== undefined) updates.coverUrl = coverPatch;
        if (pubRec) {
          await updateDoc(doc(db, 'publicProfiles', uid), updates);
        } else {
          await setDoc(doc(db, 'publicProfiles', uid), {
            ...cleanObject(nextPub as unknown as Record<string, unknown>),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (artRec && avatarPatch !== undefined) {
          await updateDoc(doc(db, 'artist_profiles', uid), {
            avatarUrl: avatarPatch,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }

      logAdminAction('Updated Profile Photo/Cover', 'user', uid);
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${uid}`);
      } else {
        throw error;
      }
    }
  };

  const adminSetUserSuspended = async (uid: string, suspended: boolean) => {
    await adminUpdateUserAccount(uid, { suspended });
    logAdminAction(suspended ? 'Suspended User' : 'Activated User', 'user', uid);
  };

  const adminSetUserRole = async (uid: string, role: AccountRole) => {
    await adminUpdateUserAccount(uid, { role });
    logAdminAction(`Changed User Role to ${role}`, 'user', uid);
  };

  const adminGrantAdminAccess = async (uid: string, email: string) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const cleanUid = uid.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanUid || !/^[A-Za-z0-9_.-]{3,128}$/.test(cleanUid)) {
      throw new Error('Please provide a valid Firebase user UID.');
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please provide a valid administrator email address.');
    }
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      await adminUpdateUserAccount(cleanUid, { role: 'admin', isAdmin: true, email: cleanEmail, verified: true });
      setAdminsList((prev) => [
        { uid: cleanUid, email: cleanEmail, addedBy: firebaseUser.email || firebaseUser.uid },
        ...prev.filter((a) => a.uid !== cleanUid),
      ]);
      logAdminAction('Granted Administrator Access', 'admins', cleanUid, cleanEmail);
      return;
    }
    try {
      await setDoc(doc(db, 'admins', cleanUid), {
        uid: cleanUid,
        email: cleanEmail,
        addedBy: firebaseUser.email || firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      logAdminAction('Granted Administrator Access', 'admins', cleanUid, cleanEmail);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `admins/${cleanUid}`);
    }
  };

  const adminRevokeAdminAccess = async (uid: string) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const cleanUid = uid.trim();
    const existing = adminsList.find((a) => a.uid === cleanUid);
    if (existing?.email && SUPER_ADMIN_EMAILS.has(existing.email.toLowerCase())) {
      throw new Error('Primary super-admin accounts cannot be revoked here.');
    }
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      await adminUpdateUserAccount(cleanUid, { role: 'listener', isAdmin: false });
      setAdminsList((prev) => prev.filter((a) => a.uid !== cleanUid));
      logAdminAction('Revoked Administrator Access', 'admins', cleanUid, existing?.email);
      return;
    }
    try {
      await deleteDoc(doc(db, 'admins', cleanUid));
      logAdminAction('Revoked Administrator Access', 'admins', cleanUid, existing?.email);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `admins/${cleanUid}`);
    }
  };

  const adminResolveReport = async (reportId: string, status: ContentReport['status'], moderatorNotes?: string) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      logAdminAction(`Marked Report ${status}`, 'report', reportId, moderatorNotes);
      setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status, moderatorNotes: moderatorNotes?.trim() } : r)));
      await recordActivityLog({
        actionType: 'report_updated',
        affectedRecordId: reportId,
        targetType: 'report',
        newValues: { status, moderatorNotes: moderatorNotes?.trim() },
      });
      return;
    }
    try {
      await updateDoc(
        doc(db, 'reports', reportId),
        cleanObject({
          status,
          moderatorNotes: moderatorNotes?.trim().slice(0, 500),
          updatedAt: serverTimestamp(),
        })
      );
      logAdminAction(`Marked Report ${status}`, 'report', reportId, moderatorNotes);
      setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status, moderatorNotes: moderatorNotes?.trim() } : r)));
      await recordActivityLog({
        actionType: 'report_updated',
        affectedRecordId: reportId,
        targetType: 'report',
        newValues: { status, moderatorNotes: moderatorNotes?.trim() },
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
    }
  };

  const adminDeleteFeedComment = async (postId: string, commentId: string) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch(
        `/api/admin/comments/feed/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}`,
        { method: 'DELETE', headers }
      );
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Could not delete feed comment.');
      }
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, commentsCount: Math.max(0, Number(p.commentsCount || 0) - 1) } : p))
      );
      logAdminAction('Deleted Feed Comment', 'feedComment', commentId, postId);
      return;
    }
    try {
      await deleteDoc(doc(db, 'feedPosts', postId, 'comments', commentId));
      logAdminAction('Deleted Feed Comment', 'feedComment', commentId, postId);
      await recordActivityLog({
        actionType: 'comment_deleted',
        affectedRecordId: commentId,
        targetType: 'feedComment',
        details: `Deleted comment on post ${postId}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `feedPosts/${postId}/comments/${commentId}`);
    }
  };

  const adminDeleteVideoComment = async (videoId: string, commentId: string) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch(
        `/api/admin/comments/video/${encodeURIComponent(videoId)}/${encodeURIComponent(commentId)}`,
        { method: 'DELETE', headers }
      );
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Could not delete video comment.');
      }
      setRawPublicVideos((prev) =>
        prev.map((v) => (v.id === videoId ? { ...v, commentsCount: Math.max(0, Number(v.commentsCount || 0) - 1) } : v))
      );
      logAdminAction('Deleted Video Comment', 'videoComment', commentId, videoId);
      return;
    }
    try {
      await deleteDoc(doc(db, 'videos', videoId, 'comments', commentId));
      logAdminAction('Deleted Video Comment', 'videoComment', commentId, videoId);
      await recordActivityLog({
        actionType: 'comment_deleted',
        affectedRecordId: commentId,
        targetType: 'videoComment',
        details: `Deleted comment on video ${videoId}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `videos/${videoId}/comments/${commentId}`);
    }
  };

  const adminBroadcastNotification = async (title: string, message: string, targetUserId?: string) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator access required.');
    const targetIds = targetUserId
      ? [targetUserId]
      : Array.from(new Set(profiles.map((p) => p.uid))).slice(0, 200);
    if (targetIds.length === 0) return;

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      if (!targetUserId || targetUserId === firebaseUser.uid) {
        const nid = makeId('notif');
        setNotifications((prev) => [
          {
            id: nid,
            userId: firebaseUser.uid,
            title: title.trim().slice(0, 160),
            message: message.trim().slice(0, 500),
            type: 'system',
            read: false,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
      logAdminAction(
        targetUserId ? 'Sent User Notification' : 'Broadcast Platform Notification',
        'notification',
        targetUserId || 'all_users',
        title.trim()
      );
      return;
    }

    const batch = writeBatch(db);
    targetIds.forEach((uid) => {
      const nid = makeId('notif');
      batch.set(doc(db, 'notifications', nid), {
        id: nid,
        userId: uid,
        title: title.trim().slice(0, 160),
        message: message.trim().slice(0, 500),
        type: 'system',
        read: false,
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();
    logAdminAction(
      targetUserId ? 'Sent User Notification' : 'Broadcast Platform Notification',
      'notification',
      targetUserId || 'all_users',
      title.trim()
    );
  };

  const adminSaveJingleSettings = async (settings: Partial<JingleSettings>) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    try {
      const rawOffset = Number(settings.offsetSec ?? jingleSettings.offsetSec ?? 0);
      const rawVolume = Number(settings.volume ?? jingleSettings.volume ?? 0.9);
      const safeOffset = Number.isFinite(rawOffset) ? Math.min(30, Math.max(0, rawOffset)) : 0;
      const safeVolume = Number.isFinite(rawVolume) ? Math.min(2, Math.max(0.05, rawVolume)) : 0.9;
      const nextJingles = settings.jingles !== undefined ? settings.jingles : (jingleSettings.jingles || []);
      const primaryActive = nextJingles.find((j) => j.active && j.url) || nextJingles[0];

      const resolvedUrl =
        settings.jingleUrl !== undefined
          ? settings.jingleUrl
          : primaryActive?.url || jingleSettings.jingleUrl || '';
      const resolvedName =
        settings.jingleName !== undefined
          ? settings.jingleName
          : primaryActive?.title || jingleSettings.jingleName || '';

      // 1. Save full multi-jingle config to Express/serverConfig Firestore store
      const savedServer = await saveJinglesConfigApi({
        enabled: settings.enabled ?? jingleSettings.enabled,
        jingleUrl: resolvedUrl,
        jingleName: resolvedName,
        position: settings.position ?? jingleSettings.position ?? 'beginning',
        offsetSec: safeOffset,
        volume: safeVolume,
        rotationMode: settings.rotationMode ?? jingleSettings.rotationMode ?? 'random',
        activeJingleId: settings.activeJingleId ?? primaryActive?.id ?? jingleSettings.activeJingleId,
        jingles: nextJingles,
        workerUrl: settings.workerUrl !== undefined ? settings.workerUrl : jingleSettings.workerUrl,
      }).catch(() => null);

      // 2. Sync to Firestore jingleSettings/global with dual-payload fallback for rules compatibility
      const coreMerged = cleanObjectDeep(
        {
          enabled: settings.enabled ?? jingleSettings.enabled,
          jingleUrl: resolvedUrl,
          jingleName: resolvedName,
          position: settings.position ?? jingleSettings.position ?? 'beginning',
          offsetSec: safeOffset,
          volume: safeVolume,
          updatedBy: firebaseUser.uid || 'admin',
          updatedAt: serverTimestamp(),
        },
        new Set(['jingleUrl'])
      );
      const fullMerged = cleanObjectDeep(
        {
          ...coreMerged,
          rotationMode: settings.rotationMode ?? jingleSettings.rotationMode ?? 'random',
          activeJingleId: settings.activeJingleId ?? primaryActive?.id ?? jingleSettings.activeJingleId,
          jingles: nextJingles,
        },
        new Set(['jingleUrl'])
      );

      const nextState: JingleSettings = {
        ...DEFAULT_JINGLE_SETTINGS,
        ...jingleSettings,
        ...settings,
        jingleUrl: savedServer?.jingleUrl ?? resolvedUrl,
        jingleName: savedServer?.jingleName ?? resolvedName,
        jingles: savedServer?.jingles ?? nextJingles,
        rotationMode: savedServer?.rotationMode ?? settings.rotationMode ?? jingleSettings.rotationMode ?? 'random',
        activeJingleId: savedServer?.activeJingleId ?? settings.activeJingleId ?? primaryActive?.id,
        offsetSec: safeOffset,
        volume: safeVolume,
      };

      if (FIRESTORE_CATALOG_DISCONNECTED) {
        setJingleSettings(nextState);
        const res = await pushCollectionsToSupabase({
          app_settings: [
            {
              ...(nextState as unknown as Record<string, unknown>),
              id: 'jingle_settings',
              updatedBy: firebaseUser.uid || 'admin',
              updatedAt: new Date().toISOString(),
            },
          ],
        });
        if (!res.ok) throw new Error(res.error || 'Could not save jingle settings to Supabase.');
        logAdminAction('Updated Jingle Settings', 'app_settings', 'jingle_settings');
        return;
      }

      try {
        await setDoc(doc(db, 'jingleSettings', 'global'), fullMerged);
      } catch (fsErr) {
        if (isPermissionDeniedFirestoreError(fsErr)) {
          await setDoc(doc(db, 'jingleSettings', 'global'), coreMerged).catch(() => {});
        }
      }

      setJingleSettings(nextState);
      logAdminAction('Updated Jingle Settings', 'jingleSettings', 'global');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'jingleSettings/global');
    }
  };

  const adminDeleteJingle = async (jingleId: string) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const updated = await deleteJingleApi(jingleId);
    const nextState: JingleSettings = {
      ...DEFAULT_JINGLE_SETTINGS,
      ...jingleSettings,
      ...updated,
    };
    setJingleSettings(nextState);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const res = await pushCollectionsToSupabase({
        app_settings: [
          {
            ...(nextState as unknown as Record<string, unknown>),
            id: 'jingle_settings',
            updatedBy: firebaseUser.uid || 'admin',
            updatedAt: new Date().toISOString(),
          },
        ],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update jingle settings in Supabase.');
      logAdminAction('Deleted Jingle', 'app_settings', jingleId);
      return;
    }
    await setDoc(
      doc(db, 'jingleSettings', 'global'),
      cleanObjectDeep(
        {
          enabled: updated.enabled,
          jingleUrl: updated.jingleUrl || '',
          jingleName: updated.jingleName || '',
          position: updated.position,
          offsetSec: updated.offsetSec,
          volume: updated.volume,
          updatedBy: firebaseUser.uid || 'admin',
          updatedAt: serverTimestamp(),
        },
        new Set(['jingleUrl'])
      )
    ).catch(() => {});
    logAdminAction('Deleted Jingle', 'jingleSettings', jingleId);
  };

  const adminReprocessTrackJingle = async (
    track: MusicTrack,
    overrideSettings?: Partial<JingleSettings>
  ): Promise<JingleProcessingResult> => {
    const active = { ...jingleSettings, ...overrideSettings };
    const sourceAudioUrl = track.originalAudioUrl || track.audioUrl;
    const result = await processTrackJingle({
      originalAudioUrl: sourceAudioUrl,
      coverUrl: track.coverUrl,
      title: track.title,
      artistName: track.artistName,
      album: track.album,
      jingleId: overrideSettings?.activeJingleId,
      jingleUrl: overrideSettings?.jingleUrl,
      enabled: active.enabled,
      position: active.position,
      offsetSec: active.offsetSec,
      volume: active.volume,
      mode: 'admin_reprocess',
      adminDirect: true,
    });

    const corePatch = cleanObject({
      originalAudioUrl: result.originalAudioUrl,
      brandedAudioUrl: result.brandedAudioUrl || '',
      // Keep audioUrl pointed at clean master if available so sequential jingle player + download both work cleanly
      audioUrl: result.originalAudioUrl || result.brandedAudioUrl,
      jingleApplied: result.jingleApplied,
      jingleStatus: result.status,
      duration: result.duration || track.duration,
      durationSec: result.durationSec || track.durationSec,
      updatedAt: serverTimestamp(),
    });
    const fullPatch = cleanObject({
      ...corePatch,
      jingleId: result.jingleId,
      jingleUrl: result.jingleUrl,
      jingleTitle: result.jingleTitle,
    });

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nowIso = new Date().toISOString();
      const updatedTrack: MusicTrack = {
        ...track,
        originalAudioUrl: result.originalAudioUrl,
        brandedAudioUrl: result.brandedAudioUrl || '',
        audioUrl: result.originalAudioUrl || result.brandedAudioUrl || track.audioUrl,
        jingleApplied: result.jingleApplied,
        jingleStatus: result.status,
        duration: result.duration || track.duration,
        durationSec: result.durationSec || track.durationSec,
        ...(result.jingleId ? { jingleId: result.jingleId } : {}),
        ...(result.jingleUrl ? { jingleUrl: result.jingleUrl } : {}),
        ...(result.jingleTitle ? { jingleTitle: result.jingleTitle } : {}),
        updatedAt: nowIso as unknown as MusicTrack['updatedAt'],
      };
      const res = await pushCollectionsToSupabase({
        music_tracks: [{ ...(updatedTrack as unknown as Record<string, unknown>), id: track.id }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not save reprocessed jingle to Supabase.');
      setRawPublicTracks((prev) => prev.map((t) => (t.id === track.id ? updatedTrack : t)));
      setAllTracksAdmin((prev) => prev.map((t) => (t.id === track.id ? updatedTrack : t)));
      setMyTracks((prev) => prev.map((t) => (t.id === track.id ? updatedTrack : t)));
    } else {
      try {
        await updateDoc(doc(db, 'musicTracks', track.id), fullPatch);
      } catch (fsErr) {
        if (!isPermissionDeniedFirestoreError(fsErr)) throw fsErr;
        await updateDoc(doc(db, 'musicTracks', track.id), corePatch);
      }
    }

    void registerShareMetadata({
      type: 'song',
      id: track.id,
      slug: track.slug,
      title: `${track.title} — ${track.artistName}`,
      imageUrl: track.coverUrl,
      authorName: track.artistName,
      originalAudioUrl: result.originalAudioUrl,
      brandedAudioUrl: result.brandedAudioUrl,
      jingleId: result.jingleId,
      jingleUrl: result.jingleUrl,
      jingleTitle: result.jingleTitle,
    });

    if (!FIRESTORE_CATALOG_DISCONNECTED) {
      const jobId = makeId('job');
      await setDoc(
        doc(db, 'audioProcessingJobs', jobId),
        cleanObject({
          id: jobId,
          trackId: track.id,
          trackTitle: track.title,
          artistId: track.artistId,
          artistName: track.artistName,
          originalAudioUrl: result.originalAudioUrl,
          brandedAudioUrl: result.brandedAudioUrl,
          jingleId: result.jingleId,
          jingleUrl: result.jingleUrl || active.jingleUrl,
          jingleTitle: result.jingleTitle,
          status: result.status === 'completed' ? 'completed' : 'pending_jingle',
          message: result.message,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      ).catch(() => {});
    }

    logAdminAction('Reprocessed Track Jingle', 'musicTrack', track.id, result.message);
    return result;
  };

  const adminCreateHeroBanner = async (data: {
    title: string;
    subtitle: string;
    badge: string;
    imageUrl: string;
    targetTab: 'home' | 'music' | 'videos' | 'podcasts' | 'feed' | 'awards';
  }) => {
    const id = makeId('banner');
    const nowIso = new Date().toISOString();
    const bannerRecord: HeroBanner = {
      id,
      title: data.title.trim(),
      subtitle: data.subtitle.trim(),
      badge: data.badge.trim(),
      imageUrl: data.imageUrl,
      targetTab: data.targetTab,
      active: true,
      createdAt: nowIso as unknown as HeroBanner['createdAt'],
    };
    try {
      setHeroBanners((prev) => [bannerRecord, ...prev]);
      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const res = await pushCollectionsToSupabase({
          hero_banners: [{ ...(bannerRecord as unknown as Record<string, unknown>), id, updatedAt: nowIso }],
        });
        if (!res.ok) throw new Error(res.error || 'Could not save hero banner to Supabase.');
      } else {
        await setDoc(
          doc(db, 'heroBanners', id),
          cleanObject({ ...bannerRecord, createdAt: serverTimestamp() })
        );
      }
      logAdminAction('Created Hero Banner', 'heroBanner', id, data.title);
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.CREATE, `heroBanners/${id}`);
      } else {
        throw error;
      }
    }
  };

  const adminUpdateHeroBanner = async (
    id: string,
    updates: Partial<Pick<HeroBanner, 'title' | 'subtitle' | 'badge' | 'imageUrl' | 'targetTab' | 'active'>>
  ) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    try {
      const payload = cleanObject({
        title: typeof updates.title === 'string' ? updates.title.trim() : undefined,
        subtitle: typeof updates.subtitle === 'string' ? updates.subtitle.trim() : undefined,
        badge: typeof updates.badge === 'string' ? updates.badge.trim() : undefined,
        imageUrl: typeof updates.imageUrl === 'string' ? updates.imageUrl.trim() : undefined,
        targetTab: updates.targetTab,
        active: typeof updates.active === 'boolean' ? updates.active : undefined,
      });
      if (Object.keys(payload).length === 0) return;
      const existing = heroBanners.find((b) => b.id === id);
      const nextBanner: HeroBanner = {
        ...(existing || {
          id,
          title: 'Zedvevo',
          subtitle: '',
          badge: 'Featured',
          imageUrl: '',
          targetTab: 'music',
          active: true,
        }),
        ...(payload as Partial<HeroBanner>),
      };
      setHeroBanners((prev) => prev.map((b) => (b.id === id ? nextBanner : b)));
      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const res = await pushCollectionsToSupabase({
          hero_banners: [{ ...(nextBanner as unknown as Record<string, unknown>), id, updatedAt: new Date().toISOString() }],
        });
        if (!res.ok) throw new Error(res.error || 'Could not update hero banner in Supabase.');
      } else {
        await updateDoc(doc(db, 'heroBanners', id), payload);
      }
      logAdminAction('Updated Hero Banner', 'heroBanner', id);
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.UPDATE, `heroBanners/${id}`);
      } else {
        throw error;
      }
    }
  };

  const adminDeleteHeroBanner = async (id: string) => {
    try {
      setHeroBanners((prev) => prev.filter((b) => b.id !== id));
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        await deleteDoc(doc(db, 'heroBanners', id));
      }
      await mirrorDeleteToSupabase('hero_banners', id);
      logAdminAction('Deleted Hero Banner', 'heroBanner', id);
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.DELETE, `heroBanners/${id}`);
      } else {
        throw error;
      }
    }
  };

  const adminCreateAdCampaign = async (data: {
    title: string;
    provider: 'Adsterra' | 'Google AdSense' | 'Direct';
    placement: AdvertisementPlacement;
    imageUrl?: string;
    targetUrl?: string;
  }) => {
    await adminCreateAdvertisement({
      title: data.title,
      provider: data.provider,
      mediaType: 'image',
      imageUrl: data.imageUrl,
      targetUrl: data.targetUrl,
      placement: data.placement,
    });
  };

  const adminToggleAd = async (adId: string, active: boolean) => {
    await adminToggleAdvertisement(adId, active);
  };

  const adminCreateAdvertisement = async (data: {
    title: string;
    description?: string;
    provider: AdProvider;
    mediaType: 'image' | 'video' | 'html' | 'script';
    adFormat?: AdvertisementFormat;
    publisherId?: string;
    zoneId?: string;
    adCode?: string;
    imageUrl?: string;
    videoUrl?: string;
    targetUrl?: string;
    placement: AdvertisementPlacement;
    targetSections?: string[];
    priority?: number;
    deviceTargeting?: DeviceTargeting;
    startDate?: string;
    endDate?: string;
    frequencyHours?: number;
    maxImpressionsPerSession?: number;
  }) => {
    const id = makeId('ad');
    const nowIso = new Date().toISOString();
    const recordObj: AdvertisementItem = {
      id,
      title: data.title.trim(),
      description: data.description?.trim(),
      provider: data.provider,
      mediaType: data.mediaType,
      adFormat: data.adFormat || (data.mediaType === 'video' ? 'video' : 'banner'),
      publisherId: data.publisherId?.trim(),
      zoneId: data.zoneId?.trim(),
      adCode: data.adCode,
      imageUrl: data.imageUrl,
      videoUrl: data.videoUrl,
      targetUrl: data.targetUrl,
      placement: data.placement,
      targetSections: data.targetSections || [],
      priority: Math.max(0, Math.min(1000, Math.round(data.priority ?? 100))),
      deviceTargeting: data.deviceTargeting || 'all',
      startDate: data.startDate,
      endDate: data.endDate,
      frequencyHours: data.frequencyHours ?? 0,
      maxImpressionsPerSession: data.maxImpressionsPerSession ?? 5,
      impressions: 0,
      clicks: 0,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setAdvertisements((prev) => [recordObj, ...prev]);
      const res = await pushCollectionsToSupabase({
        advertisements: [{ ...(recordObj as unknown as Record<string, unknown>), id }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not create advertisement in Supabase.');
      logAdminAction('Created Advertisement', 'advertisement', id, `${data.title} (${data.placement})`);
      void recordActivityLog({
        actionType: 'advertisement_updated',
        affectedRecordId: id,
        targetType: 'advertisement',
        newValues: { action: 'created', title: data.title, placement: data.placement, provider: data.provider },
      });
      return;
    }
    const fullPayload = cleanObject({
      ...recordObj,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    try {
      try {
        await setDoc(doc(db, 'advertisements', id), fullPayload);
      } catch (primaryErr) {
        if (!isPermissionDeniedError(primaryErr)) throw primaryErr;
        const resolvedFormat = data.adFormat || (data.mediaType === 'video' ? 'video' : 'banner');
        const legacyFormat: AdvertisementFormat = LEGACY_UNSUPPORTED_AD_FORMATS.has(resolvedFormat)
          ? 'ad_network_script'
          : resolvedFormat;
        const legacyCode = buildLegacyAdsterraCodeIfEmpty(data.adCode, data.zoneId, resolvedFormat);
        const legacyTargetUrl =
          data.targetUrl ||
          (resolvedFormat === 'direct_link' && data.zoneId?.trim().startsWith('http')
            ? data.zoneId.trim()
            : undefined);
        const legacyPayload = cleanObject({
          ...omitObjectKeys(fullPayload, ['publisherId', 'zoneId']),
          adFormat: legacyFormat,
          adCode: legacyCode,
          targetUrl: legacyTargetUrl,
          targetSections: buildLegacyAdMetadataSections(
            data.targetSections,
            resolvedFormat,
            data.publisherId,
            data.zoneId
          ),
        });
        await setDoc(doc(db, 'advertisements', id), legacyPayload);
      }
      logAdminAction('Created Advertisement', 'advertisement', id, `${data.title} (${data.placement})`);
      void recordActivityLog({
        actionType: 'advertisement_updated',
        affectedRecordId: id,
        targetType: 'advertisement',
        newValues: { action: 'created', title: data.title, placement: data.placement },
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `advertisements/${id}`);
    }
  };

  const adminUpdateAdvertisement = async (adId: string, updates: Partial<AdvertisementItem>) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = advertisements.find((a) => a.id === adId);
      const next = { ...(existing || { id: adId }), ...updates, id: adId, updatedAt: new Date().toISOString() } as AdvertisementItem;
      setAdvertisements((prev) => prev.map((a) => (a.id === adId ? next : a)));
      const res = await pushCollectionsToSupabase({
        advertisements: [{ ...(next as unknown as Record<string, unknown>), id: adId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update advertisement in Supabase.');
      logAdminAction('Updated Advertisement', 'advertisement', adId);
      void recordActivityLog({
        actionType: 'advertisement_updated',
        affectedRecordId: adId,
        targetType: 'advertisement',
        newValues: updates,
      });
      return;
    }
    const cleanUpdates = cleanObjectDeep(
      { ...updates, updatedAt: serverTimestamp() },
      new Set(['publisherId', 'zoneId', 'description', 'targetUrl', 'adCode'])
    );
    try {
      try {
        await updateDoc(doc(db, 'advertisements', adId), cleanUpdates);
      } catch (primaryErr) {
        if (!isPermissionDeniedError(primaryErr)) throw primaryErr;
        const existingItem = advertisements.find((a) => a.id === adId);
        const realFormat = updates.adFormat ?? existingItem?.adFormat;
        const legacyFormat =
          realFormat && LEGACY_UNSUPPORTED_AD_FORMATS.has(realFormat) ? 'ad_network_script' : realFormat;
        const effectivePub = updates.publisherId ?? existingItem?.publisherId;
        const effectiveZone = updates.zoneId ?? existingItem?.zoneId;
        const effectiveSections = updates.targetSections ?? existingItem?.targetSections;
        const legacyUpdates = cleanObjectDeep(
          {
            ...omitObjectKeys(cleanUpdates, ['publisherId', 'zoneId']),
            ...(legacyFormat ? { adFormat: legacyFormat } : {}),
            ...(updates.adFormat !== undefined ||
            updates.publisherId !== undefined ||
            updates.zoneId !== undefined ||
            updates.targetSections !== undefined
              ? {
                  targetSections: buildLegacyAdMetadataSections(
                    effectiveSections,
                    realFormat,
                    effectivePub,
                    effectiveZone
                  ),
                }
              : {}),
            updatedAt: serverTimestamp(),
          },
          new Set(['description', 'targetUrl', 'adCode'])
        );
        await updateDoc(doc(db, 'advertisements', adId), legacyUpdates);
      }
      logAdminAction('Updated Advertisement', 'advertisement', adId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `advertisements/${adId}`);
    }
  };

  const adminToggleAdvertisement = async (adId: string, active: boolean) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = advertisements.find((a) => a.id === adId);
      const next = { ...(existing || { id: adId }), id: adId, active, updatedAt: new Date().toISOString() } as AdvertisementItem;
      setAdvertisements((prev) => prev.map((a) => (a.id === adId ? next : a)));
      const res = await pushCollectionsToSupabase({
        advertisements: [{ ...(next as unknown as Record<string, unknown>), id: adId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update advertisement in Supabase.');
      logAdminAction(active ? 'Activated Advertisement' : 'Paused Advertisement', 'advertisement', adId);
      void recordActivityLog({
        actionType: 'advertisement_updated',
        affectedRecordId: adId,
        targetType: 'advertisement',
        newValues: { active },
      });
      return;
    }
    try {
      await updateDoc(doc(db, 'advertisements', adId), { active, updatedAt: serverTimestamp() });
      logAdminAction(active ? 'Activated Advertisement' : 'Paused Advertisement', 'advertisement', adId);
      void recordActivityLog({
        actionType: 'advertisement_updated',
        affectedRecordId: adId,
        targetType: 'advertisement',
        newValues: { active },
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `advertisements/${adId}`);
    }
  };

  const adminDeleteAdvertisement = async (adId: string) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setAdvertisements((prev) => prev.filter((a) => a.id !== adId));
      await mirrorDeleteToSupabase('advertisements', adId);
      logAdminAction('Deleted Advertisement', 'advertisement', adId);
      void recordActivityLog({
        actionType: 'advertisement_updated',
        affectedRecordId: adId,
        targetType: 'advertisement',
        newValues: { action: 'deleted' },
      });
      return;
    }
    try {
      await deleteDoc(doc(db, 'advertisements', adId));
      void mirrorDeleteToSupabase('advertisements', adId);
      logAdminAction('Deleted Advertisement', 'advertisement', adId);
      void recordActivityLog({
        actionType: 'advertisement_updated',
        affectedRecordId: adId,
        targetType: 'advertisement',
        newValues: { action: 'deleted' },
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `advertisements/${adId}`);
    }
  };

  // Podcast Admin CRUD
  const adminCreatePodcast = async (data: {
    title: string;
    hostName: string;
    hostBio?: string;
    hostAvatarUrl?: string;
    description?: string;
    coverUrl: string;
    category: string;
    featured?: boolean;
    exclusive?: boolean;
    isPublished: boolean;
    scheduledAt?: string;
  }) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const id = makeId('pod');
    const nowIso = new Date().toISOString();
    const record: PodcastShow = {
      id,
      title: data.title.trim(),
      hostName: data.hostName.trim(),
      hostBio: data.hostBio?.trim(),
      hostAvatarUrl: data.hostAvatarUrl,
      description: data.description?.trim(),
      coverUrl: data.coverUrl,
      category: data.category.trim(),
      featured: Boolean(data.featured),
      exclusive: Boolean(data.exclusive),
      isPublished: data.isPublished,
      scheduledAt: data.scheduledAt,
      likes: 0,
      plays: 0,
      episodesCount: 0,
      createdBy: firebaseUser.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setRawPodcasts((prev) => [record, ...prev]);
      const res = await pushCollectionsToSupabase({
        podcasts: [{ ...(record as unknown as Record<string, unknown>), id }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not save podcast show to Supabase.');
      logAdminAction('Created Podcast Show', 'podcast', id, data.title);
      return id;
    }
    try {
      await setDoc(
        doc(db, 'podcasts', id),
        cleanObject({
          ...record,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      logAdminAction('Created Podcast Show', 'podcast', id, data.title);
      return id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `podcasts/${id}`);
    }
  };

  const adminUpdatePodcast = async (podcastId: string, updates: Partial<PodcastShow>) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = rawPodcasts.find((p) => p.id === podcastId);
      const next = { ...(existing || { id: podcastId }), ...updates, id: podcastId, updatedAt: new Date().toISOString() };
      setRawPodcasts((prev) => prev.map((p) => (p.id === podcastId ? (next as PodcastShow) : p)));
      const res = await pushCollectionsToSupabase({
        podcasts: [next as unknown as Record<string, unknown>],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update podcast show in Supabase.');
      logAdminAction('Updated Podcast Show', 'podcast', podcastId);
      return;
    }
    try {
      await updateDoc(
        doc(db, 'podcasts', podcastId),
        cleanObject({ ...updates, updatedAt: serverTimestamp() })
      );
      logAdminAction('Updated Podcast Show', 'podcast', podcastId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `podcasts/${podcastId}`);
    }
  };

  const adminDeletePodcast = async (podcastId: string) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setRawPodcasts((prev) => prev.filter((p) => p.id !== podcastId));
      await mirrorDeleteToSupabase('podcasts', podcastId);
      logAdminAction('Deleted Podcast Show', 'podcast', podcastId);
      return;
    }
    try {
      await deleteDoc(doc(db, 'podcasts', podcastId));
      void mirrorDeleteToSupabase('podcasts', podcastId);
      logAdminAction('Deleted Podcast Show', 'podcast', podcastId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `podcasts/${podcastId}`);
    }
  };

  const adminCreatePodcastEpisode = async (data: {
    podcastId: string;
    title: string;
    description?: string;
    audioUrl: string;
    coverUrl?: string;
    duration: string;
    durationSec: number;
    episodeNumber?: number;
    featured?: boolean;
    exclusive?: boolean;
    isPublished: boolean;
    scheduledAt?: string;
  }) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const show = rawPodcasts.find((p) => p.id === data.podcastId);
    if (!show) throw new Error('Selected podcast show does not exist.');
    const id = makeId('ep');
    const nextNumber =
      data.episodeNumber ??
      rawPodcastEpisodes.filter((e) => e.podcastId === data.podcastId).length + 1;

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nowIso = new Date().toISOString();
      const newEpisode: PodcastEpisode = {
        id,
        podcastId: show.id,
        podcastTitle: show.title,
        hostName: show.hostName,
        title: data.title.trim(),
        description: data.description?.trim(),
        audioUrl: data.audioUrl,
        coverUrl: data.coverUrl || show.coverUrl,
        duration: data.duration,
        durationSec: data.durationSec,
        category: show.category,
        episodeNumber: nextNumber,
        featured: Boolean(data.featured),
        exclusive: Boolean(data.exclusive),
        isPublished: data.isPublished,
        scheduledAt: data.scheduledAt,
        plays: 0,
        likes: 0,
        createdBy: firebaseUser.uid,
        createdAt: nowIso as unknown as PodcastEpisode['createdAt'],
        updatedAt: nowIso as unknown as PodcastEpisode['updatedAt'],
      };
      const updatedShow: PodcastShow = {
        ...show,
        episodesCount: Math.max(0, Number(show.episodesCount || 0)) + 1,
        updatedAt: nowIso as unknown as PodcastShow['updatedAt'],
      };
      const res = await pushCollectionsToSupabase({
        podcast_episodes: [{ ...(newEpisode as unknown as Record<string, unknown>), id }],
        podcasts: [{ ...(updatedShow as unknown as Record<string, unknown>), id: show.id }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not publish podcast episode to Supabase.');
      setRawPodcastEpisodes((prev) => [newEpisode, ...prev]);
      setRawPodcasts((prev) => prev.map((p) => (p.id === show.id ? updatedShow : p)));
      logAdminAction('Published Podcast Episode', 'podcast_episode', id, data.title);
      return id;
    }

    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'podcast_episodes', id),
        cleanObject({
          id,
          podcastId: show.id,
          podcastTitle: show.title,
          hostName: show.hostName,
          title: data.title.trim(),
          description: data.description?.trim(),
          audioUrl: data.audioUrl,
          coverUrl: data.coverUrl || show.coverUrl,
          duration: data.duration,
          durationSec: data.durationSec,
          category: show.category,
          episodeNumber: nextNumber,
          featured: Boolean(data.featured),
          exclusive: Boolean(data.exclusive),
          isPublished: data.isPublished,
          scheduledAt: data.scheduledAt,
          plays: 0,
          likes: 0,
          createdBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      batch.update(doc(db, 'podcasts', show.id), {
        episodesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      logAdminAction('Published Podcast Episode', 'podcast_episode', id, data.title);
      return id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `podcast_episodes/${id}`);
    }
  };

  const adminUpdatePodcastEpisode = async (episodeId: string, updates: Partial<PodcastEpisode>) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = rawPodcastEpisodes.find((e) => e.id === episodeId);
      if (!existing) throw new Error('Podcast episode not found.');
      const nextEp = { ...existing, ...updates, updatedAt: new Date().toISOString() };
      const res = await pushCollectionsToSupabase({
        podcast_episodes: [{ ...(nextEp as unknown as Record<string, unknown>), id: episodeId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update podcast episode in Supabase.');
      setRawPodcastEpisodes((prev) => prev.map((e) => (e.id === episodeId ? (nextEp as PodcastEpisode) : e)));
      logAdminAction('Updated Podcast Episode', 'podcast_episode', episodeId);
      return;
    }
    try {
      await updateDoc(
        doc(db, 'podcast_episodes', episodeId),
        cleanObject({ ...updates, updatedAt: serverTimestamp() })
      );
      logAdminAction('Updated Podcast Episode', 'podcast_episode', episodeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `podcast_episodes/${episodeId}`);
    }
  };

  const adminDeletePodcastEpisode = async (episodeId: string) => {
    const ep = rawPodcastEpisodes.find((e) => e.id === episodeId);
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const delRes = await mirrorDeleteToSupabase('podcast_episodes', episodeId);
      if (!delRes.ok) throw new Error(delRes.error || 'Could not delete podcast episode from Supabase.');
      setRawPodcastEpisodes((prev) => prev.filter((e) => e.id !== episodeId));
      if (ep) {
        const show = rawPodcasts.find((p) => p.id === ep.podcastId);
        if (show) {
          const updatedShow: PodcastShow = {
            ...show,
            episodesCount: Math.max(0, Number(show.episodesCount || 1) - 1),
            updatedAt: new Date().toISOString() as unknown as PodcastShow['updatedAt'],
          };
          setRawPodcasts((prev) => prev.map((p) => (p.id === show.id ? updatedShow : p)));
          await pushCollectionsToSupabase({
            podcasts: [{ ...(updatedShow as unknown as Record<string, unknown>), id: show.id }],
          });
        }
      }
      logAdminAction('Deleted Podcast Episode', 'podcast_episode', episodeId);
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'podcast_episodes', episodeId));
      if (ep) {
        batch.update(doc(db, 'podcasts', ep.podcastId), {
          episodesCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      void mirrorDeleteToSupabase('podcast_episodes', episodeId);
      logAdminAction('Deleted Podcast Episode', 'podcast_episode', episodeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `podcast_episodes/${episodeId}`);
    }
  };

  const adminPublishPodcastAnnouncement = async (announcementText: string, podcastTitle?: string) => {
    if (!firebaseUser || !isAdmin) return;
    await adminSaveSettings({ announcementText });
    const postId = makeId('post');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const nowIso = new Date().toISOString();
      const postObj: FeedPost = {
        id: postId,
        userId: firebaseUser.uid,
        userName: currentProfile?.displayName || 'Zedvevo Official',
        userAvatar: currentProfile?.avatarUrl,
        userRole: 'admin',
        content: podcastTitle
          ? `Podcast Announcement — ${podcastTitle}: ${announcementText}`
          : `Podcast Announcement: ${announcementText}`,
        mediaType: 'none',
        likes: 0,
        commentsCount: 0,
        reposts: 0,
        isSponsored: false,
        createdAt: nowIso as unknown as FeedPost['createdAt'],
        updatedAt: nowIso as unknown as FeedPost['updatedAt'],
      };
      setFeedPosts((prev) => [postObj, ...prev]);
      await pushCollectionsToSupabase({
        feed_posts: [{ ...(postObj as unknown as Record<string, unknown>), id: postId }],
      });
      logAdminAction('Published Podcast Announcement', 'podcast', podcastTitle || 'announcement');
      return;
    }
    await setDoc(
      doc(db, 'feedPosts', postId),
      cleanObject({
        id: postId,
        userId: firebaseUser.uid,
        userName: currentProfile?.displayName || 'Zedvevo Official',
        userAvatar: currentProfile?.avatarUrl,
        userRole: 'admin',
        content: podcastTitle
          ? `Podcast Announcement — ${podcastTitle}: ${announcementText}`
          : `Podcast Announcement: ${announcementText}`,
        mediaType: 'none',
        likes: 0,
        commentsCount: 0,
        reposts: 0,
        isSponsored: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    logAdminAction('Published Podcast Announcement', 'podcast', podcastTitle || 'announcement');
  };

  // Weekly Top 5 Songs Publishing
  const adminSaveWeeklyTop5 = async (entries: WeeklyTopSongEntry[]) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const periodId = entries[0]?.periodId || weeklyPeriodInfo.periodId;
    const nowIso = new Date().toISOString();
    const docs: WeeklyTopSongEntry[] = entries.slice(0, 5).map((entry, idx) => {
      const rank = idx + 1;
      const docId = `top5_${periodId}_r${rank}`;
      return {
        id: docId,
        periodId,
        weekStart: entry.weekStart || weeklyPeriodInfo.weekStart,
        weekEnd: entry.weekEnd || weeklyPeriodInfo.weekEnd,
        rank,
        trackId: entry.trackId,
        title: entry.title,
        artistId: entry.artistId,
        artistName: entry.artistName,
        coverUrl: entry.coverUrl || '/assets/zedvevo-logo.svg',
        weeklyStreams: Math.max(0, Math.round(entry.weeklyStreams)),
        totalStreams: Math.max(0, Math.round(entry.totalStreams)),
        weeklyLikes: Math.max(0, Math.round(entry.weeklyLikes)),
        uniqueListeners: Math.max(0, Math.round(entry.uniqueListeners)),
        score: Number(entry.score || 0),
        featured: Boolean(entry.featured),
        isOverride: Boolean(entry.isOverride),
        updatedAt: nowIso,
      };
    });
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const prevIds = weeklyTopSongsStored.filter((old) => old.periodId === periodId).map((o) => o.id);
      setWeeklyTopSongsStored((prev) => [...docs, ...prev.filter((o) => o.periodId !== periodId)]);
      for (const oldId of prevIds) {
        if (!docs.some((d) => d.id === oldId)) {
          await mirrorDeleteToSupabase('weekly_top_songs', oldId);
        }
      }
      const res = await pushCollectionsToSupabase({
        weekly_top_songs: docs.map((d) => ({ ...(d as unknown as Record<string, unknown>), id: d.id })),
      });
      if (!res.ok) throw new Error(res.error || 'Could not save Weekly Top 5 to Supabase.');
      logAdminAction('Published Top 5 Songs of the Week', 'weekly_top_songs', periodId);
      return;
    }
    const batch = writeBatch(db);
    weeklyTopSongsStored
      .filter((old) => old.periodId === periodId)
      .forEach((old) => batch.delete(doc(db, 'weekly_top_songs', old.id)));
    docs.forEach((d) => {
      batch.set(doc(db, 'weekly_top_songs', d.id), cleanObject({ ...d, updatedAt: serverTimestamp() }));
    });
    await batch.commit();
    logAdminAction('Published Top 5 Songs of the Week', 'weekly_top_songs', periodId);
  };

  const adminSaveSettings = async (settings: Partial<AdminSettings> & { _explicitClearFields?: string[] }) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const explicitClears = new Set<string>(
      Array.isArray(settings._explicitClearFields)
        ? settings._explicitClearFields.map((f) => String(f || '').trim())
        : []
    );
    const { _explicitClearFields: _ignoredClears, ...cleanSettingsInput } = settings;
    const preserveBrandingImages = (baseObj: AdminSettings, incomingObj: Partial<AdminSettings>) => {
      const protectedKeys: Array<'logoUrl' | 'faviconUrl' | 'heroBannerUrl' | 'backgroundImageUrl' | 'playerLogoUrl'> = [
        'logoUrl',
        'faviconUrl',
        'heroBannerUrl',
        'backgroundImageUrl',
        'playerLogoUrl',
      ];
      const preserved: Partial<AdminSettings> = {};
      for (const key of protectedKeys) {
        if (explicitClears.has(key)) continue;
        const baseVal = typeof baseObj[key] === 'string' ? baseObj[key]!.trim() : '';
        const incVal = typeof incomingObj[key] === 'string' ? incomingObj[key]!.trim() : '';
        if (baseVal && !incVal) {
          preserved[key] = baseVal;
        }
      }
      return preserved;
    };

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const runSave = async () => {
        const base: AdminSettings = applyFallbackAdSettings(
          { ...DEFAULT_SETTINGS, ...adminSettingsRef.current },
          fallbackAdsterraStateRef.current
        );
        const nowIso = new Date().toISOString();
        const nowMs = Date.parse(nowIso) || Date.now();
        const rawSongFee = Number(cleanSettingsInput.songPublishFeeZmw ?? base.songPublishFeeZmw);
        const normalizedSongFee =
          Number.isFinite(rawSongFee) && rawSongFee >= 0 ? Math.round(rawSongFee * 100) / 100 : base.songPublishFeeZmw;
        const rawVideoFee = Number(cleanSettingsInput.videoPublishFeeZmw ?? base.videoPublishFeeZmw ?? normalizedSongFee);
        const normalizedVideoFee =
          Number.isFinite(rawVideoFee) && rawVideoFee >= 0 ? Math.round(rawVideoFee * 100) / 100 : normalizedSongFee;
        const rawAlbumFee = Number(cleanSettingsInput.albumPublishFeeZmw ?? base.albumPublishFeeZmw ?? 75);
        const normalizedAlbumFee =
          Number.isFinite(rawAlbumFee) && rawAlbumFee >= 0 ? Math.round(rawAlbumFee * 100) / 100 : (base.albumPublishFeeZmw ?? 75);
        const rawDistFee = Number(cleanSettingsInput.distributionFeeZmw ?? base.distributionFeeZmw ?? 150);
        const normalizedDistFee =
          Number.isFinite(rawDistFee) && rawDistFee >= 0 ? Math.round(rawDistFee * 100) / 100 : (base.distributionFeeZmw ?? 150);
        const nextSettings: AdminSettings = {
          ...base,
          ...cleanSettingsInput,
          ...preserveBrandingImages(base, cleanSettingsInput),
          songPublishFeeZmw: normalizedSongFee,
          videoPublishFeeZmw: normalizedVideoFee,
          albumPublishFeeZmw: normalizedAlbumFee,
          distributionFeeZmw: normalizedDistFee,
          socialLinks: { ...(base.socialLinks || {}), ...(cleanSettingsInput.socialLinks || {}) },
          adsterraConfig: cleanSettingsInput.adsterraConfig
            ? mergeAdsterraConfigs(base.adsterraConfig, cleanSettingsInput.adsterraConfig)
            : base.adsterraConfig,
        };
        const res = await pushCollectionsToSupabase({
          app_settings: [
            {
              id: 'admin_settings',
              ...(nextSettings as unknown as Record<string, unknown>),
              ...(explicitClears.size > 0 ? { _explicitClearFields: Array.from(explicitClears) } : {}),
              updatedAt: nowIso,
            },
          ],
        });
        if (!res.ok) throw new Error(res.error || 'Could not save settings to Supabase.');
        adminSettingsRef.current = nextSettings;
        adminSettingsUpdatedAtMsRef.current = nowMs;
        lastRemoteSupabaseTsRef.current = Date.now();
        setAdminSettings(nextSettings);
        try {
          window.dispatchEvent(
            new CustomEvent('zedvevo:realtime-sync', {
              detail: { table: 'app_settings', eventType: 'UPDATE', id: 'admin_settings', record: nextSettings },
            })
          );
          window.dispatchEvent(
            new CustomEvent('zedvevo:seo-sync', { detail: { id: 'admin_settings', record: nextSettings } })
          );
          if (typeof BroadcastChannel !== 'undefined') {
            const ch = new window.BroadcastChannel('zedvevo_live_sync');
            ch.postMessage({ kind: 'admin_settings', id: 'admin_settings', updatedAt: nowIso });
            ch.close();
          }
        } catch {
          // Ignore BroadcastChannel unavailability
        }
        logAdminAction('Saved Platform Branding & System Operations', 'app_settings', 'admin_settings');
        await recordActivityLog({
          actionType: 'admin_settings_updated',
          affectedRecordId: 'admin_settings',
          targetType: 'settings',
          newValues: Object.keys(settings),
          details: 'Updated platform settings & WhatsApp support configuration',
        });
      };
      // Serialize concurrent settings writes (e.g. uploading Header Logo and Favicon Icon back-to-back)
      const queued = adminSettingsWriteQueueRef.current.then(runSave, runSave);
      adminSettingsWriteQueueRef.current = queued.catch(() => {});
      await queued;
      return;
    }
    try {
      const serverSnap = await getDocFromServer(doc(db, 'adminSettings', 'global')).catch(() => null);
      const baseSettings: AdminSettings = applyFallbackAdSettings(
        serverSnap?.exists()
          ? { ...DEFAULT_SETTINGS, ...adminSettings, ...(serverSnap.data() as AdminSettings) }
          : { ...DEFAULT_SETTINGS, ...adminSettings },
        fallbackAdsterraStateRef.current
      );

      const rawSongFee = Number(settings.songPublishFeeZmw ?? baseSettings.songPublishFeeZmw);
      const rawVideoFee = Number(settings.videoPublishFeeZmw ?? baseSettings.videoPublishFeeZmw ?? rawSongFee);
      const rawAnnualFee = Number(settings.annualPlanFeeZmw ?? baseSettings.annualPlanFeeZmw);
      const rawCommission = Number(settings.platformCommissionPct ?? baseSettings.platformCommissionPct);
      const rawSyncVersion = settings.youtubeSyncVersion ?? baseSettings.youtubeSyncVersion;
      const syncVersionInt =
        rawSyncVersion !== undefined && Number.isFinite(Number(rawSyncVersion))
          ? Math.trunc(Number(rawSyncVersion))
          : undefined;

      const preserveEmptySettingKeys = new Set([
        'adsterraPopunderUrl',
        'appDescription',
        'logoUrl',
        'faviconUrl',
        'heroBannerUrl',
        'backgroundImageUrl',
        'announcementText',
        'maintenanceMessage',
        'seoMetaTitle',
        'seoMetaDescription',
        'seoKeywords',
        'googleAdSenseClientId',
        'adsterraPublisherId',
        'publisherId',
        'zoneId',
        'adCode',
        'socialBarZoneId',
        'socialBarCode',
        'popunderZoneId',
        'popunderCode',
        'popunderUrl',
        'playerLogoUrl',
        'website',
        'youtube',
        'instagram',
        'facebook',
        'tiktok',
        'whatsapp',
        'helpLabel',
        'helpMessage',
      ]);

      const mergedSocialLinks = cleanObjectDeep(
        {
          ...(baseSettings.socialLinks || {}),
          ...(settings.socialLinks || {}),
        },
        preserveEmptySettingKeys
      );

      const defaultAdsterraPlacements = DEFAULT_SETTINGS.adsterraConfig?.placements || {};
      const incomingAdsterra: Partial<AdsterraConfig> = settings.adsterraConfig || {};
      const existingAdsterra: Partial<AdsterraConfig> =
        mergeAdsterraConfigs(baseSettings.adsterraConfig, fallbackAdsterraStateRef.current?.adsterraConfig) || {};
      const resolvedAdsterraPubId = (
        incomingAdsterra.publisherId ??
        settings.adsterraPublisherId ??
        existingAdsterra.publisherId ??
        baseSettings.adsterraPublisherId ??
        ''
      )
        .trim()
        .slice(0, 64);
      const resolvedPopunderUrl = (
        incomingAdsterra.popunderUrl ??
        settings.adsterraPopunderUrl ??
        existingAdsterra.popunderUrl ??
        baseSettings.adsterraPopunderUrl ??
        ''
      )
        .trim()
        .slice(0, 2048);

      const nowMs = Date.now();
      const mergedAdsterraConfig: AdsterraConfig = {
        enabled: incomingAdsterra.enabled ?? existingAdsterra.enabled ?? false,
        publisherId: resolvedAdsterraPubId,
        socialBarEnabled: incomingAdsterra.socialBarEnabled ?? existingAdsterra.socialBarEnabled ?? false,
        socialBarZoneId: (incomingAdsterra.socialBarZoneId ?? existingAdsterra.socialBarZoneId ?? '').trim().slice(0, 128),
        socialBarCode: (incomingAdsterra.socialBarCode ?? existingAdsterra.socialBarCode ?? '').slice(0, 12000),
        popunderEnabled: incomingAdsterra.popunderEnabled ?? existingAdsterra.popunderEnabled ?? false,
        popunderZoneId: (incomingAdsterra.popunderZoneId ?? existingAdsterra.popunderZoneId ?? '').trim().slice(0, 128),
        popunderCode: (incomingAdsterra.popunderCode ?? existingAdsterra.popunderCode ?? '').slice(0, 12000),
        popunderUrl: resolvedPopunderUrl,
        popunderDownloadOnly: true,
        popunderFrequencySeconds: Number.isFinite(
          Number(incomingAdsterra.popunderFrequencySeconds ?? existingAdsterra.popunderFrequencySeconds)
        )
          ? Math.max(
              0,
              Math.min(
                3600,
                Math.round(
                  Number(incomingAdsterra.popunderFrequencySeconds ?? existingAdsterra.popunderFrequencySeconds)
                )
              )
            )
          : 60,
        updatedAtMs: nowMs,
        placements: {
          homepage_hero: {
            ...(defaultAdsterraPlacements.homepage_hero || { enabled: false, format: 'banner' }),
            ...(existingAdsterra.placements?.homepage_hero || {}),
            ...(incomingAdsterra.placements?.homepage_hero || {}),
          },
          music: {
            ...(defaultAdsterraPlacements.music || { enabled: false, format: 'banner' }),
            ...(existingAdsterra.placements?.music || {}),
            ...(incomingAdsterra.placements?.music || {}),
          },
          videos: {
            ...(defaultAdsterraPlacements.videos || { enabled: false, format: 'banner' }),
            ...(existingAdsterra.placements?.videos || {}),
            ...(incomingAdsterra.placements?.videos || {}),
          },
          podcasts: {
            ...(defaultAdsterraPlacements.podcasts || { enabled: false, format: 'banner' }),
            ...(existingAdsterra.placements?.podcasts || {}),
            ...(incomingAdsterra.placements?.podcasts || {}),
          },
          between_listings: {
            ...(defaultAdsterraPlacements.between_listings || { enabled: false, format: 'native_banner' }),
            ...(existingAdsterra.placements?.between_listings || {}),
            ...(incomingAdsterra.placements?.between_listings || {}),
          },
        },
      };

      const mergedData: Record<string, unknown> = cleanObjectDeep(
        {
          songPublishFeeZmw: Number.isFinite(rawSongFee) && rawSongFee >= 0 ? Math.round(rawSongFee * 100) / 100 : 12,
          videoPublishFeeZmw: Number.isFinite(rawVideoFee) && rawVideoFee >= 0 ? Math.round(rawVideoFee * 100) / 100 : (Number.isFinite(rawSongFee) && rawSongFee >= 0 ? Math.round(rawSongFee * 100) / 100 : 12),
          annualPlanFeeZmw: Number.isFinite(rawAnnualFee) && rawAnnualFee >= 0 ? rawAnnualFee : 250,
          platformCommissionPct:
            Number.isFinite(rawCommission) && rawCommission >= 0
              ? Math.min(100, rawCommission)
              : 20,
          adsterraPopunderUrl: resolvedPopunderUrl,
          appName: (settings.appName ?? baseSettings.appName ?? 'Zedvevo').trim().slice(0, 80) || 'Zedvevo',
          appDescription: (settings.appDescription ?? baseSettings.appDescription ?? 'Music · Videos · Podcasts · Creators').slice(0, 400),
          logoUrl: (settings.logoUrl ?? baseSettings.logoUrl ?? '').slice(0, 2048),
          faviconUrl: (settings.faviconUrl ?? baseSettings.faviconUrl ?? '').slice(0, 2048),
          heroBannerUrl: (settings.heroBannerUrl ?? baseSettings.heroBannerUrl ?? '').slice(0, 2048),
          backgroundImageUrl: (settings.backgroundImageUrl ?? baseSettings.backgroundImageUrl ?? '').slice(0, 2048),
          primaryColor: (settings.primaryColor ?? baseSettings.primaryColor ?? '#071B3A').slice(0, 24),
          secondaryColor: (settings.secondaryColor ?? baseSettings.secondaryColor ?? '#102D52').slice(0, 24),
          accentColor: (settings.accentColor ?? baseSettings.accentColor ?? '#236BCE').slice(0, 24),
          announcementText: (settings.announcementText ?? baseSettings.announcementText ?? '').slice(0, 300),
          homepageSections: (settings.homepageSections ?? baseSettings.homepageSections ?? DEFAULT_HOMEPAGE_SECTIONS).slice(0, 25),
          navLabels: settings.navLabels ?? baseSettings.navLabels ?? DEFAULT_SETTINGS.navLabels,
          officialYouTubeStatus: settings.officialYouTubeStatus ?? baseSettings.officialYouTubeStatus,
          autoPublishYouTube: settings.autoPublishYouTube ?? baseSettings.autoPublishYouTube,
          lipilaEnabled: settings.lipilaEnabled ?? baseSettings.lipilaEnabled,
          lipilaPublicConfig: settings.lipilaPublicConfig ?? baseSettings.lipilaPublicConfig,
          maintenanceMode: settings.maintenanceMode ?? baseSettings.maintenanceMode ?? false,
          maintenanceMessage: (settings.maintenanceMessage ?? baseSettings.maintenanceMessage ?? '').slice(0, 300),
          allowRegistrations: settings.allowRegistrations ?? baseSettings.allowRegistrations ?? true,
          allowSongUploads: settings.allowSongUploads ?? baseSettings.allowSongUploads ?? true,
          allowVideoUploads: settings.allowVideoUploads ?? baseSettings.allowVideoUploads ?? true,
          allowFeedPosts: settings.allowFeedPosts ?? baseSettings.allowFeedPosts ?? true,
          allowComments: settings.allowComments ?? baseSettings.allowComments ?? true,
          requireUploadFee: settings.requireUploadFee ?? baseSettings.requireUploadFee ?? true,
          defaultDownloadsEnabled: settings.defaultDownloadsEnabled ?? baseSettings.defaultDownloadsEnabled ?? true,
          enableYouTubeDiscovery: settings.enableYouTubeDiscovery ?? baseSettings.enableYouTubeDiscovery ?? true,
          showSiteViewsCounter: settings.showSiteViewsCounter ?? baseSettings.showSiteViewsCounter ?? true,
          showHeroBanner: settings.showHeroBanner ?? baseSettings.showHeroBanner ?? true,
          showMostViewedHome: settings.showMostViewedHome ?? baseSettings.showMostViewedHome ?? true,
          seoMetaTitle: (settings.seoMetaTitle ?? baseSettings.seoMetaTitle ?? '').slice(0, 120),
          seoMetaDescription: (settings.seoMetaDescription ?? baseSettings.seoMetaDescription ?? '').slice(0, 320),
          seoKeywords: (settings.seoKeywords ?? baseSettings.seoKeywords ?? '').slice(0, 300),
          socialLinks: mergedSocialLinks,
          googleAdSenseClientId: (settings.googleAdSenseClientId ?? baseSettings.googleAdSenseClientId ?? '').slice(0, 64),
          adsterraPublisherId: resolvedAdsterraPubId,
          adsterraConfig: mergedAdsterraConfig,
          adNetworksConfig: settings.adNetworksConfig ?? baseSettings.adNetworksConfig ?? {},
          playerBrandName: (settings.playerBrandName ?? baseSettings.playerBrandName ?? 'Zedvevo').trim().slice(0, 80) || 'Zedvevo',
          playerLogoUrl: (settings.playerLogoUrl ?? baseSettings.playerLogoUrl ?? '').slice(0, 2048),
          playerPrimaryColor: (settings.playerPrimaryColor ?? baseSettings.playerPrimaryColor ?? '#071B3A').slice(0, 24),
          playerAccentColor: (settings.playerAccentColor ?? baseSettings.playerAccentColor ?? '#236BCE').slice(0, 24),
          playerAutoplayDefault: settings.playerAutoplayDefault ?? baseSettings.playerAutoplayDefault ?? true,
          playerDefaultDownloadsEnabled: settings.playerDefaultDownloadsEnabled ?? baseSettings.playerDefaultDownloadsEnabled ?? true,
          playerShowDownloadMenu: settings.playerShowDownloadMenu ?? baseSettings.playerShowDownloadMenu ?? true,
          playerShowHomeSection: settings.playerShowHomeSection ?? baseSettings.playerShowHomeSection ?? true,
          playerRecommendationCategories:
            (settings.playerRecommendationCategories ??
            baseSettings.playerRecommendationCategories ??
            DEFAULT_SETTINGS.playerRecommendationCategories).slice(0, 20),
          youtubeSyncVersion: syncVersionInt,
          updatedAt: serverTimestamp(),
        },
        preserveEmptySettingKeys
      );

      const publicSafeConfig = cleanObjectDeep(
        {
          appName: mergedData.appName,
          appDescription: mergedData.appDescription,
          logoUrl: mergedData.logoUrl,
          faviconUrl: mergedData.faviconUrl,
          heroBannerUrl: mergedData.heroBannerUrl,
          backgroundImageUrl: mergedData.backgroundImageUrl,
          primaryColor: mergedData.primaryColor,
          secondaryColor: mergedData.secondaryColor,
          accentColor: mergedData.accentColor,
          announcementText: mergedData.announcementText,
          homepageSections: mergedData.homepageSections,
          navLabels: mergedData.navLabels,
          autoPublishYouTube: mergedData.autoPublishYouTube,
          maintenanceMode: mergedData.maintenanceMode,
          maintenanceMessage: mergedData.maintenanceMessage,
          allowRegistrations: mergedData.allowRegistrations,
          allowSongUploads: mergedData.allowSongUploads,
          allowVideoUploads: mergedData.allowVideoUploads,
          allowFeedPosts: mergedData.allowFeedPosts,
          allowComments: mergedData.allowComments,
          requireUploadFee: mergedData.requireUploadFee,
          defaultDownloadsEnabled: mergedData.defaultDownloadsEnabled,
          enableYouTubeDiscovery: mergedData.enableYouTubeDiscovery,
          showSiteViewsCounter: mergedData.showSiteViewsCounter,
          showHeroBanner: mergedData.showHeroBanner,
          showMostViewedHome: mergedData.showMostViewedHome,
          seoMetaTitle: mergedData.seoMetaTitle,
          seoMetaDescription: mergedData.seoMetaDescription,
          seoKeywords: mergedData.seoKeywords,
          socialLinks: mergedData.socialLinks,
          googleAdSenseClientId: mergedData.googleAdSenseClientId,
          adsterraPublisherId: mergedData.adsterraPublisherId,
          adsterraConfig: mergedData.adsterraConfig,
          adNetworksConfig: mergedData.adNetworksConfig,
          playerBrandName: mergedData.playerBrandName,
          playerLogoUrl: mergedData.playerLogoUrl,
          playerPrimaryColor: mergedData.playerPrimaryColor,
          playerAccentColor: mergedData.playerAccentColor,
          playerAutoplayDefault: mergedData.playerAutoplayDefault,
          playerDefaultDownloadsEnabled: mergedData.playerDefaultDownloadsEnabled,
          playerShowDownloadMenu: mergedData.playerShowDownloadMenu,
          playerShowHomeSection: mergedData.playerShowHomeSection,
          playerRecommendationCategories: mergedData.playerRecommendationCategories,
          youtubeSyncVersion: mergedData.youtubeSyncVersion,
          updatedAt: serverTimestamp(),
        },
        preserveEmptySettingKeys
      );

      let usedLegacyFallback = false;
      let strippedExtraSettings: Partial<AdminSettings> = {};

      try {
        await setDoc(doc(db, 'adminSettings', 'global'), mergedData);
        await setDoc(doc(db, 'publicConfig', 'global'), publicSafeConfig);
      } catch (primaryErr) {
        if (!isPermissionDeniedError(primaryErr)) throw primaryErr;
        usedLegacyFallback = true;

        const stripTiers: readonly (readonly string[])[] = [
          ['adNetworksConfig'],
          ['adNetworksConfig', 'adsterraConfig'],
          ['adNetworksConfig', 'adsterraConfig', 'adsterraPublisherId', 'youtubeSyncVersion'],
          [
            'adNetworksConfig',
            'adsterraConfig',
            'adsterraPublisherId',
            'youtubeSyncVersion',
            'playerBrandName',
            'playerLogoUrl',
            'playerPrimaryColor',
            'playerAccentColor',
            'playerAutoplayDefault',
            'playerDefaultDownloadsEnabled',
            'playerShowDownloadMenu',
            'playerShowHomeSection',
            'playerRecommendationCategories',
            'showHeroBanner',
            'showMostViewedHome',
            'lipilaPublicConfig',
          ],
        ];

        let adminWriteSucceeded = false;
        let acceptedDropKeys: readonly string[] = stripTiers[0];
        let lastTierErr: unknown = primaryErr;

        for (const dropKeys of stripTiers) {
          try {
            await setDoc(doc(db, 'adminSettings', 'global'), omitObjectKeys(mergedData, dropKeys));
            adminWriteSucceeded = true;
            acceptedDropKeys = dropKeys;
            break;
          } catch (tierErr) {
            lastTierErr = tierErr;
            if (!isPermissionDeniedError(tierErr)) throw tierErr;
          }
        }
        if (!adminWriteSucceeded) throw lastTierErr;

        let publicWriteSucceeded = false;
        for (const dropKeys of stripTiers) {
          const combinedDrop = Array.from(new Set([...acceptedDropKeys, ...dropKeys]));
          try {
            await setDoc(doc(db, 'publicConfig', 'global'), omitObjectKeys(publicSafeConfig, combinedDrop));
            publicWriteSucceeded = true;
            acceptedDropKeys = combinedDrop;
            break;
          } catch (pubErr) {
            if (!isPermissionDeniedError(pubErr)) throw pubErr;
          }
        }
        if (!publicWriteSucceeded) {
          await setDoc(
            doc(db, 'publicConfig', 'global'),
            omitObjectKeys(publicSafeConfig, stripTiers[stripTiers.length - 1])
          ).catch(() => {});
        }

        const extra: Record<string, unknown> = {};
        for (const k of acceptedDropKeys) {
          if (k === 'adsterraConfig' || k === 'updatedAt') continue;
          if (mergedData[k] !== undefined) {
            extra[k] = mergedData[k];
          }
        }
        strippedExtraSettings = extra as Partial<AdminSettings>;

        const fallbackPayloadObj = {
          v: 1,
          updatedAtMs: nowMs,
          adsterraConfig: mergedAdsterraConfig,
          ...(Object.keys(strippedExtraSettings).length > 0 ? { extraSettings: strippedExtraSettings } : {}),
        };
        const serializedPayload = JSON.stringify(fallbackPayloadObj);
        if (serializedPayload.length > 12000) {
          throw new Error(
            'Adsterra integration codes exceed the 12,000-character limit. Keep global codes concise or store large unit scripts in Create Ad / Code Placement.'
          );
        }

        const cfgDocRef = doc(db, 'advertisements', ADSTERRA_CONFIG_DOC_ID);
        const existingCfgSnap = await getDocFromServer(cfgDocRef).catch(() => null);
        if (existingCfgSnap?.exists()) {
          await updateDoc(cfgDocRef, {
            title: 'Zedvevo Adsterra Config',
            description: 'Internal Adsterra integration configuration',
            provider: 'Adsterra',
            mediaType: 'script',
            adFormat: 'ad_network_script',
            adCode: serializedPayload,
            placement: 'all_placements',
            targetSections: [ADSTERRA_CONFIG_MARKER],
            priority: 0,
            deviceTargeting: 'all',
            active: true,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(cfgDocRef, {
            id: ADSTERRA_CONFIG_DOC_ID,
            title: 'Zedvevo Adsterra Config',
            description: 'Internal Adsterra integration configuration',
            provider: 'Adsterra',
            mediaType: 'script',
            adFormat: 'ad_network_script',
            adCode: serializedPayload,
            placement: 'all_placements',
            targetSections: [ADSTERRA_CONFIG_MARKER],
            priority: 0,
            deviceTargeting: 'all',
            impressions: 0,
            clicks: 0,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        fallbackAdsterraStateRef.current = {
          updatedAtMs: nowMs,
          adsterraConfig: mergedAdsterraConfig,
          extraSettings: strippedExtraSettings,
        };
      }

      if (!usedLegacyFallback && mergedData.adsterraConfig) {
        fallbackAdsterraStateRef.current = {
          updatedAtMs: nowMs,
          adsterraConfig: mergedAdsterraConfig,
        };
      }

      const reloadedSnap = await getDocFromServer(doc(db, 'adminSettings', 'global')).catch(() => null);
      if (reloadedSnap?.exists()) {
        const nextMerged = applyFallbackAdSettings(
          {
            ...DEFAULT_SETTINGS,
            ...(reloadedSnap.data() as AdminSettings),
            ...(usedLegacyFallback ? strippedExtraSettings : {}),
            adsterraConfig: mergedAdsterraConfig,
          },
          fallbackAdsterraStateRef.current
        );
        setAdminSettings(nextMerged);
      } else {
        setAdminSettings((prev) =>
          applyFallbackAdSettings(
            {
              ...DEFAULT_SETTINGS,
              ...prev,
              ...settings,
              adsterraConfig: mergedAdsterraConfig,
            },
            fallbackAdsterraStateRef.current
          )
        );
      }
      logAdminAction('Saved Platform Branding & System Operations', 'adminSettings', 'global');
      await recordActivityLog({
        actionType: 'admin_settings_updated',
        affectedRecordId: 'global',
        targetType: 'settings',
        newValues: Object.keys(settings),
        details: 'Updated platform settings',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'adminSettings/global');
    }
  };

  const syncYouTubeApisRealtime = async (): Promise<void> => {
    await Promise.all([
      refreshIntegrationsStatus(),
      refreshOfficialYouTubeStatus().catch(() => null),
      fetchOfficialChannelVideos(true).catch(() => []),
      searchYouTubeDiscover(youtubeDiscoverQuery || 'Zambian music video official', true),
    ]);
    if (firebaseUser && isAdmin) {
      const nextVer = Date.now();
      lastYoutubeSyncVersionRef.current = nextVer;
      await adminSaveSettings({ youtubeSyncVersion: nextVer }).catch(() => {});
    }
  };

  const adminUpdatePaymentStatus = async (
    paymentId: string,
    status: 'verified' | 'failed' | 'refunded',
    userId: string,
    type: 'subscription' | 'song_publish',
    trackId?: string
  ) => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setPayments((prev) => prev.map((p) => (p.id === paymentId ? { ...p, status } : p)));
      if (status === 'verified') {
        if (type === 'subscription' && userId) {
          const nextYear = new Date();
          nextYear.setFullYear(nextYear.getFullYear() + 1);
          await adminUpdateUserAccount(userId, {
            isSubscribed: true,
          }).catch(() => {});
          setAllUsers((prev) =>
            prev.map((u) =>
              u.uid === userId
                ? { ...u, isSubscribed: true, subscriptionExpiry: nextYear.toISOString().split('T')[0] }
                : u
            )
          );
        } else if (type === 'song_publish' && trackId) {
          await adminUpdateSongFull(trackId, { isPaidPublish: true, isPublished: true }).catch(() => {});
        }
      }
      logAdminAction(`Payment ${status}`, 'payment', paymentId);
      await recordActivityLog({
        actionType: 'payment_status_updated',
        affectedRecordId: paymentId,
        targetType: 'payment',
        newValues: { status, userId, type, trackId },
        details: `Admin marked payment ${paymentId} as ${status}`,
      });
      return;
    }
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', paymentId), { status, updatedAt: serverTimestamp() });
      if (status === 'verified') {
        if (type === 'subscription') {
          const nextYear = new Date();
          nextYear.setFullYear(nextYear.getFullYear() + 1);
          batch.update(doc(db, 'users', userId), {
            isSubscribed: true,
            subscriptionExpiry: nextYear.toISOString().split('T')[0],
            updatedAt: serverTimestamp(),
          });
        } else if (type === 'song_publish' && trackId) {
          batch.update(doc(db, 'musicTracks', trackId), {
            isPaidPublish: true,
            isPublished: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      setPayments((prev) => prev.map((p) => (p.id === paymentId ? { ...p, status } : p)));
      logAdminAction(`Payment ${status}`, 'payment', paymentId);
      await recordActivityLog({
        actionType: 'payment_status_updated',
        affectedRecordId: paymentId,
        targetType: 'payment',
        newValues: { status, userId, type, trackId },
        details: `Admin marked payment ${paymentId} as ${status}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `payments/${paymentId}`);
    }
  };

  const adminUpdateWithdrawalStatus = async (withdrawalId: string, status: 'processing' | 'paid' | 'rejected') => {
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setWithdrawals((prev) => prev.map((w) => (w.id === withdrawalId ? { ...w, status } : w)));
      logAdminAction(`Withdrawal ${status}`, 'withdrawal', withdrawalId);
      return;
    }
    try {
      await updateDoc(doc(db, 'withdrawals', withdrawalId), {
        status,
        updatedAt: serverTimestamp(),
      });
      logAdminAction(`Withdrawal ${status}`, 'withdrawal', withdrawalId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `withdrawals/${withdrawalId}`);
    }
  };

  // Local Awards Admin CRUD & Winner Publishing Actions
  const adminSaveAwardsCampaign = async (
    data: Partial<AwardsCampaign> & { title: string }
  ): Promise<string> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const isEdit = Boolean(data.id);
    const id = data.id || makeId('camp');
    const nominationFeeZmw = Math.max(
      0,
      Number.isFinite(Number(data.nominationFeeZmw)) ? Number(data.nominationFeeZmw) : awardSettings.defaultNominationFeeZmw ?? 20
    );
    const votePriceZmw = Math.max(
      0,
      Number.isFinite(Number(data.votePriceZmw)) ? Number(data.votePriceZmw) : awardSettings.defaultVotePriceZmw ?? 5
    );
    const payload = cleanObjectDeep(
      {
        id,
        title: data.title.trim().slice(0, 160),
        description: (data.description ?? '').trim().slice(0, 2000),
        bannerUrl: (data.bannerUrl ?? '').trim(),
        status: data.status || 'active',
        registrationEnabled: data.registrationEnabled !== false,
        nominationFeeZmw,
        votePriceZmw,
        freeNominations: Boolean(data.freeNominations),
        freeVoting: Boolean(data.freeVoting),
        resultsPublished: Boolean(data.resultsPublished),
        startDate: data.startDate ? String(data.startDate).slice(0, 40) : undefined,
        endDate: data.endDate ? String(data.endDate).slice(0, 40) : undefined,
        totalVotes: Math.max(0, Math.round(Number(data.totalVotes ?? 0))),
        totalNominees: Math.max(0, Math.round(Number(data.totalNominees ?? 0))),
        nominationRevenueZmw: Math.max(0, Number(data.nominationRevenueZmw ?? 0)),
        votingRevenueZmw: Math.max(0, Number(data.votingRevenueZmw ?? 0)),
        totalRevenueZmw: Math.max(0, Number(data.totalRevenueZmw ?? 0)),
        updatedAt: serverTimestamp(),
      },
      new Set(['description', 'bannerUrl'])
    );

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = awardsCampaigns.find((c) => c.id === id);
      const nextCampaign = {
        ...(existing || {}),
        ...payload,
        id,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as AwardsCampaign;
      setAwardsCampaigns((prev) =>
        prev.some((c) => c.id === id) ? prev.map((c) => (c.id === id ? nextCampaign : c)) : [nextCampaign, ...prev]
      );
      const res = await pushCollectionsToSupabase({
        awards_campaigns: [{ ...(nextCampaign as unknown as Record<string, unknown>), id }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not save awards campaign to Supabase.');
      logAdminAction(isEdit ? 'Updated Awards Campaign' : 'Created Awards Campaign', 'awards_campaign', id, data.title);
      return id;
    }

    try {
      if (isEdit) {
        const updatePayload = { ...payload };
        delete updatePayload.id;
        await updateDoc(doc(db, 'awards_campaigns', id), updatePayload);
        logAdminAction('Updated Awards Campaign', 'awards_campaign', id, data.title);
      } else {
        await setDoc(doc(db, 'awards_campaigns', id), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        logAdminAction('Created Awards Campaign', 'awards_campaign', id, data.title);
      }
      return id;
    } catch (error) {
      handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `awards_campaigns/${id}`);
      throw error;
    }
  };

  const adminSetCampaignStatus = async (campaignId: string, status: AwardsCampaign['status']) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = awardsCampaigns.find((c) => c.id === campaignId);
      const next = { ...(existing || { id: campaignId }), id: campaignId, status, updatedAt: new Date().toISOString() } as AwardsCampaign;
      setAwardsCampaigns((prev) => prev.map((c) => (c.id === campaignId ? next : c)));
      const res = await pushCollectionsToSupabase({
        awards_campaigns: [{ ...(next as unknown as Record<string, unknown>), id: campaignId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update campaign status in Supabase.');
      logAdminAction(`Set Campaign Status: ${status}`, 'awards_campaign', campaignId);
      return;
    }
    try {
      await updateDoc(doc(db, 'awards_campaigns', campaignId), {
        status,
        updatedAt: serverTimestamp(),
      });
      logAdminAction(`Set Campaign Status: ${status}`, 'awards_campaign', campaignId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `awards_campaigns/${campaignId}`);
    }
  };

  const adminSetCampaignNominationsOpen = async (campaignId: string, open: boolean) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = awardsCampaigns.find((c) => c.id === campaignId);
      const next = { ...(existing || { id: campaignId }), id: campaignId, registrationEnabled: Boolean(open), updatedAt: new Date().toISOString() } as AwardsCampaign;
      setAwardsCampaigns((prev) => prev.map((c) => (c.id === campaignId ? next : c)));
      const res = await pushCollectionsToSupabase({
        awards_campaigns: [{ ...(next as unknown as Record<string, unknown>), id: campaignId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update campaign nominations in Supabase.');
      logAdminAction(
        open ? 'Opened Campaign Nominations' : 'Closed Campaign Nominations',
        'awards_campaign',
        campaignId
      );
      return;
    }
    try {
      await updateDoc(doc(db, 'awards_campaigns', campaignId), {
        registrationEnabled: Boolean(open),
        updatedAt: serverTimestamp(),
      });
      setAwardsCampaigns((prev) =>
        prev.map((c) => (c.id === campaignId ? { ...c, registrationEnabled: Boolean(open) } : c))
      );
      logAdminAction(
        open ? 'Opened Campaign Nominations' : 'Closed Campaign Nominations',
        'awards_campaign',
        campaignId
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `awards_campaigns/${campaignId}`);
    }
  };

  const adminUpdateArtistProfile = async (
    uid: string,
    updates: Partial<PublicProfile>
  ): Promise<{ updatedTracks: number; updatedAlbums: number; updatedVideos: number }> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const cleanUid = uid.trim();
    if (!cleanUid) throw new Error('Invalid artist ID.');
    const nowIso = new Date().toISOString();
    const existingPub = profiles.find((p) => p.uid === cleanUid);
    const existingArt = artistProfiles.find((a) => a.uid === cleanUid);
    const existingUser = allUsers.find((u) => u.uid === cleanUid);

    const nextName = typeof updates.displayName === 'string' ? updates.displayName.trim() : '';
    const nextAvatar = typeof updates.avatarUrl === 'string' ? updates.avatarUrl.trim() : '';

    const mergedProfile: PublicProfile = {
      ...(existingPub || {
        uid: cleanUid,
        displayName: nextName || existingArt?.artistName || existingUser?.displayName || 'Zedvevo Artist',
        role: existingUser?.role || 'artist',
        verified: Boolean(existingArt?.verified ?? false),
        followersCount: existingArt?.followersCount ?? 0,
        followingCount: existingArt?.followingCount ?? 0,
      }),
      ...updates,
      uid: cleanUid,
      ...(nextName ? { displayName: nextName } : {}),
    };

    const mergedArtist: ArtistProfile = {
      ...(existingArt || {
        uid: cleanUid,
        artistName: nextName || mergedProfile.displayName,
        genre: updates.genre ?? mergedProfile.genre ?? '',
        country: updates.country ?? mergedProfile.country ?? '',
        city: updates.city ?? mergedProfile.city ?? '',
        followersCount: mergedProfile.followersCount ?? 0,
        followingCount: mergedProfile.followingCount ?? 0,
        verified: Boolean(mergedProfile.verified),
      }),
      uid: cleanUid,
      ...(nextName ? { artistName: nextName } : {}),
      ...(nextAvatar ? { avatarUrl: nextAvatar } : {}),
      ...(updates.bio !== undefined ? { bio: updates.bio } : {}),
      ...(updates.genre !== undefined ? { genre: updates.genre } : {}),
      ...(updates.country !== undefined ? { country: updates.country } : {}),
      ...(updates.city !== undefined ? { city: updates.city } : {}),
      ...(updates.verified !== undefined ? { verified: updates.verified } : {}),
    };

    const matchingTracks = [...allTracksAdmin, ...rawPublicTracks].filter(
      (t, idx, arr) => t.artistId === cleanUid && arr.findIndex((x) => x.id === t.id) === idx
    );
    const matchingAlbums = rawPublicAlbums.filter((a) => a.artistId === cleanUid);
    const matchingVideos = rawPublicVideos.filter((v) => v.artistId === cleanUid);

    const changedTracks: MusicTrack[] = [];
    const changedAlbums: AlbumItem[] = [];
    const changedVideos: VideoItem[] = [];

    if (nextName) {
      for (const t of matchingTracks) {
        if (t.artistName !== nextName) changedTracks.push({ ...t, artistName: nextName });
      }
      for (const a of matchingAlbums) {
        if (a.artistName !== nextName) changedAlbums.push({ ...a, artistName: nextName });
      }
      for (const v of matchingVideos) {
        if (v.artistName !== nextName || (nextAvatar && v.authorAvatarUrl !== nextAvatar)) {
          changedVideos.push({
            ...v,
            artistName: nextName,
            ...(nextAvatar ? { authorAvatarUrl: nextAvatar } : {}),
          });
        }
      }
    }

    try {
      // Update React state immediately so Admin and public views reflect new names & images right away
      setProfiles((prev) =>
        prev.some((p) => p.uid === cleanUid)
          ? prev.map((p) => (p.uid === cleanUid ? mergedProfile : p))
          : [mergedProfile, ...prev]
      );
      setArtistProfiles((prev) =>
        prev.some((a) => a.uid === cleanUid)
          ? prev.map((a) => (a.uid === cleanUid ? mergedArtist : a))
          : [mergedArtist, ...prev]
      );
      if (changedTracks.length > 0) {
        const trackMap = new Map(changedTracks.map((t) => [t.id, t]));
        setRawPublicTracks((prev) => prev.map((t) => trackMap.get(t.id) || t));
        setAllTracksAdmin((prev) => prev.map((t) => trackMap.get(t.id) || t));
      }
      if (changedAlbums.length > 0) {
        const albumMap = new Map(changedAlbums.map((a) => [a.id, a]));
        setRawPublicAlbums((prev) => prev.map((a) => albumMap.get(a.id) || a));
      }
      if (changedVideos.length > 0) {
        const videoMap = new Map(changedVideos.map((v) => [v.id, v]));
        setRawPublicVideos((prev) => prev.map((v) => videoMap.get(v.id) || v));
      }

      if (FIRESTORE_CATALOG_DISCONNECTED) {
        const res = await pushCollectionsToSupabase({
          public_profiles: [
            { ...(mergedProfile as unknown as Record<string, unknown>), id: cleanUid, uid: cleanUid, updatedAt: nowIso },
          ],
          artist_profiles: [
            { ...(mergedArtist as unknown as Record<string, unknown>), id: cleanUid, uid: cleanUid, updatedAt: nowIso },
          ],
          ...(changedTracks.length > 0
            ? {
                music_tracks: changedTracks.map((t) => ({
                  ...(t as unknown as Record<string, unknown>),
                  id: t.id,
                  updatedAt: nowIso,
                })),
              }
            : {}),
          ...(changedAlbums.length > 0
            ? {
                albums: changedAlbums.map((a) => ({
                  ...(a as unknown as Record<string, unknown>),
                  id: a.id,
                  updatedAt: nowIso,
                })),
              }
            : {}),
          ...(changedVideos.length > 0
            ? {
                videos: changedVideos.map((v) => ({
                  ...(v as unknown as Record<string, unknown>),
                  id: v.id,
                  updatedAt: nowIso,
                })),
              }
            : {}),
        });
        if (!res.ok) {
          throw new Error(res.error || 'Could not save artist profile to Supabase.');
        }
      } else {
        const payload = cleanObjectDeep(
          { ...updates, updatedAt: serverTimestamp() },
          new Set(['bio', 'location', 'country', 'city', 'genre', 'contactEmail', 'contactPhone', 'username', 'coverUrl'])
        );
        await updateDoc(doc(db, 'publicProfiles', cleanUid), payload);
        await updateDoc(
          doc(db, 'artist_profiles', cleanUid),
          cleanObjectDeep({
            artistName: updates.displayName,
            genre: updates.genre,
            country: updates.country,
            city: updates.city,
            bio: updates.bio,
            avatarUrl: updates.avatarUrl,
            verified: updates.verified,
            updatedAt: serverTimestamp(),
          })
        ).catch(() => {});
        if (changedTracks.length + changedAlbums.length + changedVideos.length > 0) {
          const batch = writeBatch(db);
          for (const t of changedTracks) {
            batch.update(doc(db, 'musicTracks', t.id), { artistName: nextName, updatedAt: serverTimestamp() });
          }
          for (const a of changedAlbums) {
            batch.update(doc(db, 'albums', a.id), { artistName: nextName, updatedAt: serverTimestamp() });
          }
          for (const v of changedVideos) {
            batch.update(doc(db, 'videos', v.id), {
              artistName: nextName,
              ...(nextAvatar ? { authorAvatarUrl: nextAvatar } : {}),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit().catch(() => {});
        }
      }

      logAdminAction('Updated Artist Profile', 'publicProfile', cleanUid, nextName || cleanUid);
      await recordActivityLog({
        actionType: 'artist_profile_updated',
        affectedRecordId: cleanUid,
        targetType: 'artistProfile',
        previousValues: existingPub ? { displayName: existingPub.displayName, genre: existingPub.genre } : undefined,
        newValues: { displayName: mergedProfile.displayName, genre: mergedProfile.genre },
      });
      return {
        updatedTracks: changedTracks.length,
        updatedAlbums: changedAlbums.length,
        updatedVideos: changedVideos.length,
      };
    } catch (error) {
      if (!FIRESTORE_CATALOG_DISCONNECTED) {
        handleFirestoreError(error, OperationType.UPDATE, `publicProfiles/${cleanUid}`);
      }
      throw error;
    }
  };

  const adminCreateArtistProfile = async (data: {
    displayName: string;
    username?: string;
    genre?: string;
    city?: string;
    country?: string;
    bio?: string;
    avatarUrl?: string;
    coverUrl?: string;
    verified?: boolean;
    featured?: boolean;
  }): Promise<string> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const displayName = data.displayName.trim();
    if (!displayName) throw new Error('Artist name is required.');
    const uid = makeId('artist');
    const nowIso = new Date().toISOString();
    const cleanUsername = (data.username || '').trim().replace(/^@+/, '') || makeContentSlug(displayName, uid).slice(0, 40);
    const publicProfile: PublicProfile = {
      uid,
      displayName,
      username: cleanUsername,
      role: 'artist',
      genre: (data.genre || 'Music').trim(),
      city: (data.city || 'Lusaka').trim(),
      country: (data.country || 'Zambia').trim(),
      location: [(data.city || 'Lusaka').trim(), (data.country || 'Zambia').trim()].filter(Boolean).join(', '),
      bio: (data.bio || '').trim(),
      avatarUrl: (data.avatarUrl || '').trim(),
      coverUrl: (data.coverUrl || '').trim(),
      verified: Boolean(data.verified),
      featured: Boolean(data.featured),
      followersCount: 0,
      followingCount: 0,
      followerIds: [],
      followingIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const artistProfile: ArtistProfile = {
      uid,
      artistName: displayName,
      genre: publicProfile.genre || 'Music',
      city: publicProfile.city || 'Lusaka',
      country: publicProfile.country || 'Zambia',
      bio: publicProfile.bio || '',
      avatarUrl: publicProfile.avatarUrl || '',
      verified: Boolean(data.verified),
      followersCount: 0,
      followingCount: 0,
      followerIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setProfiles((prev) => [publicProfile, ...prev.filter((p) => p.uid !== uid)]);
    setArtistProfiles((prev) => [artistProfile, ...prev.filter((a) => a.uid !== uid)]);

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const res = await pushCollectionsToSupabase({
        public_profiles: [{ ...(publicProfile as unknown as Record<string, unknown>), id: uid }],
        artist_profiles: [{ ...(artistProfile as unknown as Record<string, unknown>), id: uid }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not create artist in Supabase.');
      logAdminAction('Created Artist Profile', 'artistProfile', uid, displayName);
      return uid;
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'publicProfiles', uid), { ...publicProfile, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    batch.set(doc(db, 'artist_profiles', uid), { ...artistProfile, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    await batch.commit();
    logAdminAction('Created Artist Profile', 'artistProfile', uid, displayName);
    return uid;
  };

  const adminDeleteArtistProfile = async (uid: string): Promise<void> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const cleanUid = uid.trim();
    if (!cleanUid) return;
    if (cleanUid === firebaseUser.uid) {
      throw new Error('You cannot delete your own active administrator account.');
    }
    setProfiles((prev) => prev.filter((p) => p.uid !== cleanUid));
    setArtistProfiles((prev) => prev.filter((a) => a.uid !== cleanUid));

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      await Promise.all([
        mirrorDeleteToSupabase('public_profiles', cleanUid),
        mirrorDeleteToSupabase('artist_profiles', cleanUid),
      ]);
      logAdminAction('Deleted Artist Profile', 'artistProfile', cleanUid);
      return;
    }
    await Promise.all([
      deleteDoc(doc(db, 'publicProfiles', cleanUid)).catch(() => {}),
      deleteDoc(doc(db, 'artist_profiles', cleanUid)).catch(() => {}),
    ]);
    void mirrorDeleteToSupabase('public_profiles', cleanUid);
    void mirrorDeleteToSupabase('artist_profiles', cleanUid);
    logAdminAction('Deleted Artist Profile', 'artistProfile', cleanUid);
  };

  const adminDeleteAwardsCampaign = async (campaignId: string) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setAwardsCampaigns((prev) => prev.filter((c) => c.id !== campaignId));
      await mirrorDeleteToSupabase('awards_campaigns', campaignId);
      logAdminAction('Deleted Awards Campaign', 'awards_campaign', campaignId);
      return;
    }
    try {
      await deleteDoc(doc(db, 'awards_campaigns', campaignId));
      void mirrorDeleteToSupabase('awards_campaigns', campaignId);
      logAdminAction('Deleted Awards Campaign', 'awards_campaign', campaignId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `awards_campaigns/${campaignId}`);
    }
  };

  const adminSaveAwardCategory = async (
    data: Partial<AwardCategory> & { campaignId: string; name: string }
  ): Promise<string> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const isEdit = Boolean(data.id);
    const id = data.id || makeId('cat');
    const raw: Record<string, unknown> = {
      id,
      campaignId: data.campaignId,
      name: data.name.trim().slice(0, 140),
      description: (data.description ?? '').trim().slice(0, 800),
      sortOrder: Math.max(0, Math.round(Number(data.sortOrder ?? 0))),
      freeNomination: Boolean(data.freeNomination),
      freeVoting: Boolean(data.freeVoting),
      nomineeCount: Math.max(0, Math.round(Number(data.nomineeCount ?? 0))),
      totalVotes: Math.max(0, Math.round(Number(data.totalVotes ?? 0))),
      updatedAt: serverTimestamp(),
    };
    if (data.nominationFeeZmw !== undefined && data.nominationFeeZmw !== null && String(data.nominationFeeZmw) !== '') {
      raw.nominationFeeZmw = Math.max(0, Number(data.nominationFeeZmw));
    }
    if (data.votePriceZmw !== undefined && data.votePriceZmw !== null && String(data.votePriceZmw) !== '') {
      raw.votePriceZmw = Math.max(0, Number(data.votePriceZmw));
    }
    if (data.winnerNomineeId) {
      raw.winnerNomineeId = data.winnerNomineeId;
    }

    const payload = cleanObjectDeep(raw, new Set(['description']));
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = awardCategories.find((c) => c.id === id);
      const nextCat = {
        ...(existing || {}),
        ...payload,
        id,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as AwardCategory;
      setAwardCategories((prev) =>
        prev.some((c) => c.id === id) ? prev.map((c) => (c.id === id ? nextCat : c)) : [...prev, nextCat]
      );
      const res = await pushCollectionsToSupabase({
        award_categories: [{ ...(nextCat as unknown as Record<string, unknown>), id }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not save award category to Supabase.');
      logAdminAction(isEdit ? 'Updated Award Category' : 'Created Award Category', 'award_category', id, data.name);
      return id;
    }
    try {
      if (isEdit) {
        const updatePayload = { ...payload };
        delete updatePayload.id;
        delete updatePayload.campaignId;
        await updateDoc(doc(db, 'award_categories', id), updatePayload);
        logAdminAction('Updated Award Category', 'award_category', id, data.name);
      } else {
        await setDoc(doc(db, 'award_categories', id), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        logAdminAction('Created Award Category', 'award_category', id, data.name);
      }
      return id;
    } catch (error) {
      handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `award_categories/${id}`);
      throw error;
    }
  };

  const adminDeleteAwardCategory = async (categoryId: string) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setAwardCategories((prev) => prev.filter((c) => c.id !== categoryId));
      await mirrorDeleteToSupabase('award_categories', categoryId);
      logAdminAction('Deleted Award Category', 'award_category', categoryId);
      return;
    }
    try {
      await deleteDoc(doc(db, 'award_categories', categoryId));
      void mirrorDeleteToSupabase('award_categories', categoryId);
      logAdminAction('Deleted Award Category', 'award_category', categoryId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `award_categories/${categoryId}`);
    }
  };

  const adminSaveAwardNominee = async (
    data: Partial<AwardNominee> & { campaignId: string; categoryId: string; name: string }
  ): Promise<string> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const isEdit = Boolean(data.id);
    const id = data.id || makeId('nom');
    const socialLinksClean = cleanObjectDeep((data.socialLinks || {}) as Record<string, unknown>);
    const raw: Record<string, unknown> = {
      id,
      campaignId: data.campaignId,
      categoryId: data.categoryId,
      name: data.name.trim().slice(0, 120),
      bio: (data.bio ?? '').trim().slice(0, 1500),
      photoUrl: (data.photoUrl ?? '').trim(),
      promoImageUrl: (data.promoImageUrl ?? '').trim(),
      location: (data.location ?? '').trim().slice(0, 120),
      phoneNumber: (data.phoneNumber ?? '').trim().slice(0, 40),
      email: (data.email ?? '').trim().slice(0, 254),
      socialLinks: socialLinksClean,
      status: data.status || 'approved',
      paymentStatus: data.paymentStatus || (isEdit ? undefined : 'admin_added'),
      registrationReference: data.registrationReference,
      amountPaidZmw: data.amountPaidZmw !== undefined ? Math.max(0, Number(data.amountPaidZmw)) : undefined,
      voteCount:
        data.voteCount !== undefined
          ? Math.max(0, Math.round(Number(data.voteCount) || 0))
          : Math.max(0, Math.round(Number(awardNominees.find((n) => n.id === id)?.voteCount ?? 0))),
      isWinner: Boolean(data.isWinner),
      submittedByUid: data.submittedByUid || firebaseUser.uid,
      updatedAt: serverTimestamp(),
    };
    const payload = cleanObjectDeep(raw, new Set(['bio', 'photoUrl', 'promoImageUrl', 'location', 'phoneNumber', 'email']));
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = awardNominees.find((n) => n.id === id);
      const nextNom = {
        ...(existing || {}),
        ...payload,
        id,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as AwardNominee;
      setAwardNominees((prev) =>
        prev.some((n) => n.id === id) ? prev.map((n) => (n.id === id ? nextNom : n)) : [nextNom, ...prev]
      );
      const res = await pushCollectionsToSupabase({
        award_nominees: [{ ...(nextNom as unknown as Record<string, unknown>), id }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not save award nominee to Supabase.');
      logAdminAction(isEdit ? 'Updated Award Nominee' : 'Added Award Nominee', 'award_nominee', id, data.name);
      if (!isEdit) {
        void triggerPushEventApi({
          category: 'nominee',
          title: `New Award Nominee: ${data.name}`,
          body: `${data.name} has been nominated in Zedvevo Local Awards! Tap to view & vote.`,
          url: '/awards',
        });
      }
      return id;
    }
    try {
      if (isEdit) {
        const updatePayload = { ...payload };
        delete updatePayload.id;
        await updateDoc(doc(db, 'award_nominees', id), updatePayload);
        logAdminAction('Updated Award Nominee', 'award_nominee', id, data.name);
      } else {
        const batch = writeBatch(db);
        batch.set(doc(db, 'award_nominees', id), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        if (payload.status === 'approved') {
          batch.update(doc(db, 'awards_campaigns', data.campaignId), {
            totalNominees: increment(1),
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'award_categories', data.categoryId), {
            nomineeCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        logAdminAction('Added Award Nominee', 'award_nominee', id, data.name);
      }
      return id;
    } catch (error) {
      handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `award_nominees/${id}`);
      throw error;
    }
  };

  const adminSetAwardNomineeStatus = async (nomineeId: string, status: AwardNominee['status']) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const existing = awardNominees.find((n) => n.id === nomineeId);
      if (!existing) throw new Error('Nominee not found.');
      const next: AwardNominee = { ...existing, status, updatedAt: new Date().toISOString() };
      setAwardNominees((prev) => prev.map((n) => (n.id === nomineeId ? next : n)));
      const res = await pushCollectionsToSupabase({
        award_nominees: [{ ...(next as unknown as Record<string, unknown>), id: nomineeId }],
      });
      if (!res.ok) throw new Error(res.error || 'Could not update nominee status in Supabase.');
      logAdminAction(`Set Nominee Status: ${status}`, 'award_nominee', nomineeId);
      return;
    }
    try {
      await updateDoc(doc(db, 'award_nominees', nomineeId), {
        status,
        updatedAt: serverTimestamp(),
      });
      logAdminAction(`Set Nominee Status: ${status}`, 'award_nominee', nomineeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `award_nominees/${nomineeId}`);
    }
  };

  const adminAdjustAwardNomineeVotes = async (nomineeId: string, voteCount: number) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const target = awardNominees.find((n) => n.id === nomineeId);
    const nextVotes = Math.max(0, Math.round(Number(voteCount) || 0));
    const nowIso = new Date().toISOString();

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      if (!target) throw new Error('Nominee not found.');
      const updatedNominee: AwardNominee = { ...target, voteCount: nextVotes, updatedAt: nowIso };
      const updatedNominees = awardNominees.map((n) => (n.id === nomineeId ? updatedNominee : n));
      setAwardNominees(updatedNominees);

      const categoryTotal = updatedNominees
        .filter((n) => n.categoryId === target.categoryId)
        .reduce((sum, n) => sum + (Number(n.voteCount) || 0), 0);
      const campaignTotal = updatedNominees
        .filter((n) => n.campaignId === target.campaignId)
        .reduce((sum, n) => sum + (Number(n.voteCount) || 0), 0);

      const catObj = awardCategories.find((c) => c.id === target.categoryId);
      const updatedCat = catObj ? { ...catObj, totalVotes: categoryTotal, updatedAt: nowIso } : null;
      const campObj = awardsCampaigns.find((c) => c.id === target.campaignId);
      const updatedCamp = campObj ? { ...campObj, totalVotes: campaignTotal, updatedAt: nowIso } : null;

      if (updatedCat) setAwardCategories((prev) => prev.map((c) => (c.id === target.categoryId ? updatedCat : c)));
      if (updatedCamp) setAwardsCampaigns((prev) => prev.map((c) => (c.id === target.campaignId ? updatedCamp : c)));

      const res = await pushCollectionsToSupabase({
        award_nominees: [{ ...(updatedNominee as unknown as Record<string, unknown>), id: nomineeId }],
        ...(updatedCat ? { award_categories: [{ ...(updatedCat as unknown as Record<string, unknown>), id: updatedCat.id }] } : {}),
        ...(updatedCamp ? { awards_campaigns: [{ ...(updatedCamp as unknown as Record<string, unknown>), id: updatedCamp.id }] } : {}),
      });
      if (!res.ok) throw new Error(res.error || 'Could not update nominee votes in Supabase.');
      logAdminAction('Adjusted Nominee Votes', 'award_nominee', nomineeId, `Votes set to ${nextVotes}`);
      return;
    }

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'award_nominees', nomineeId), {
        voteCount: nextVotes,
        updatedAt: serverTimestamp(),
      });

      if (target) {
        const updatedNominees = awardNominees.map((n) =>
          n.id === nomineeId ? { ...n, voteCount: nextVotes } : n
        );
        const categoryTotal = updatedNominees
          .filter((n) => n.categoryId === target.categoryId)
          .reduce((sum, n) => sum + (Number(n.voteCount) || 0), 0);
        const campaignTotal = updatedNominees
          .filter((n) => n.campaignId === target.campaignId)
          .reduce((sum, n) => sum + (Number(n.voteCount) || 0), 0);

        batch.update(doc(db, 'award_categories', target.categoryId), {
          totalVotes: categoryTotal,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'awards_campaigns', target.campaignId), {
          totalVotes: campaignTotal,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      logAdminAction('Adjusted Nominee Votes', 'award_nominee', nomineeId, `Votes set to ${nextVotes}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `award_nominees/${nomineeId}`);
    }
  };

  const adminCastAwardVote = async (params: {
    campaignId: string;
    categoryId: string;
    nomineeId: string;
    voteQuantity: number;
  }): Promise<{ paymentReference: string; nextVoteCount: number }> => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const qty = Math.max(1, Math.min(1000, Math.round(Number(params.voteQuantity) || 1)));
    const target = awardNominees.find((n) => n.id === params.nomineeId);
    const nextVoteCount = Math.max(0, Number(target?.voteCount ?? 0) + qty);
    const paymentReference = `ZED-ADMIN-VOTE-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const apiRes = await initiatePublicAwardVoteApi({
        campaignId: params.campaignId,
        categoryId: params.categoryId,
        nomineeId: params.nomineeId,
        voteQuantity: qty,
      });
      if (apiRes.status !== 'paid') {
        throw new Error(apiRes.error || apiRes.message || 'Unable to record admin vote.');
      }
      const confirmedVotes =
        typeof apiRes.nextVoteCount === 'number' && Number.isFinite(apiRes.nextVoteCount)
          ? Math.max(0, Math.round(apiRes.nextVoteCount))
          : nextVoteCount;
      const nowIso = new Date().toISOString();
      setAwardNominees((prev) =>
        prev.map((n) => (n.id === params.nomineeId ? { ...n, voteCount: confirmedVotes, updatedAt: nowIso } : n))
      );
      setAwardCategories((prev) =>
        prev.map((c) =>
          c.id === params.categoryId
            ? { ...c, totalVotes: Math.max(0, Number(c.totalVotes || 0) + qty), updatedAt: nowIso }
            : c
        )
      );
      setAwardsCampaigns((prev) =>
        prev.map((c) =>
          c.id === params.campaignId
            ? { ...c, totalVotes: Math.max(0, Number(c.totalVotes || 0) + qty), updatedAt: nowIso }
            : c
        )
      );
      logAdminAction('Admin Free Vote', 'award_nominee', params.nomineeId, `+${qty} votes (${apiRes.paymentReference})`);
      return { paymentReference: apiRes.paymentReference, nextVoteCount: confirmedVotes };
    }

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'award_nominees', params.nomineeId), {
        voteCount: increment(qty),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'award_categories', params.categoryId), {
        totalVotes: increment(qty),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'awards_campaigns', params.campaignId), {
        totalVotes: increment(qty),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      logAdminAction('Admin Free Vote', 'award_nominee', params.nomineeId, `+${qty} votes (${paymentReference})`);
      return { paymentReference, nextVoteCount };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `award_nominees/${params.nomineeId}`);
      throw error;
    }
  };

  const adminDeleteAwardNominee = async (nomineeId: string) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const target = awardNominees.find((n) => n.id === nomineeId);
    const remaining = awardNominees.filter((n) => n.id !== nomineeId);
    setAwardNominees(remaining);

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      await mirrorDeleteToSupabase('award_nominees', nomineeId);
      if (target) {
        const nowIso = new Date().toISOString();
        const catTotal = remaining.filter((n) => n.categoryId === target.categoryId).reduce((s, n) => s + (Number(n.voteCount) || 0), 0);
        const campTotal = remaining.filter((n) => n.campaignId === target.campaignId).reduce((s, n) => s + (Number(n.voteCount) || 0), 0);
        const catObj = awardCategories.find((c) => c.id === target.categoryId);
        const campObj = awardsCampaigns.find((c) => c.id === target.campaignId);
        const updatedCat = catObj ? { ...catObj, totalVotes: catTotal, updatedAt: nowIso } : null;
        const updatedCamp = campObj ? { ...campObj, totalVotes: campTotal, updatedAt: nowIso } : null;
        if (updatedCat) setAwardCategories((prev) => prev.map((c) => (c.id === target.categoryId ? updatedCat : c)));
        if (updatedCamp) setAwardsCampaigns((prev) => prev.map((c) => (c.id === target.campaignId ? updatedCamp : c)));
        await pushCollectionsToSupabase({
          ...(updatedCat ? { award_categories: [{ ...(updatedCat as unknown as Record<string, unknown>), id: updatedCat.id }] } : {}),
          ...(updatedCamp ? { awards_campaigns: [{ ...(updatedCamp as unknown as Record<string, unknown>), id: updatedCamp.id }] } : {}),
        });
      }
      logAdminAction('Deleted Award Nominee', 'award_nominee', nomineeId);
      return;
    }
    try {
      await deleteDoc(doc(db, 'award_nominees', nomineeId));
      void mirrorDeleteToSupabase('award_nominees', nomineeId);
      logAdminAction('Deleted Award Nominee', 'award_nominee', nomineeId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `award_nominees/${nomineeId}`);
    }
  };

  const adminAnnounceAwardWinners = async (
    campaignId: string,
    categoryWinnersMap?: Record<string, string>
  ) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const cats = awardCategories.filter((c) => c.campaignId === campaignId);
    const noms = awardNominees.filter((n) => n.campaignId === campaignId && n.status === 'approved');
    const winnerNomineeIds = new Set<string>();
    const nowIso = new Date().toISOString();

    if (FIRESTORE_CATALOG_DISCONNECTED) {
      const updatedCats: AwardCategory[] = [];
      cats.forEach((cat) => {
        const explicitWinner = categoryWinnersMap?.[cat.id] || cat.winnerNomineeId;
        const catNominees = noms
          .filter((n) => n.categoryId === cat.id)
          .sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0));
        const selectedWinnerId = explicitWinner || catNominees[0]?.id;
        if (selectedWinnerId) {
          winnerNomineeIds.add(selectedWinnerId);
          updatedCats.push({ ...cat, winnerNomineeId: selectedWinnerId, updatedAt: nowIso });
        }
      });
      const updatedNoms = awardNominees
        .filter((n) => n.campaignId === campaignId)
        .map((nom) => ({ ...nom, isWinner: winnerNomineeIds.has(nom.id), updatedAt: nowIso }));
      const campObj = awardsCampaigns.find((c) => c.id === campaignId);
      const updatedCamp = campObj ? { ...campObj, resultsPublished: true, updatedAt: nowIso } : null;

      setAwardCategories((prev) => prev.map((c) => updatedCats.find((u) => u.id === c.id) || c));
      setAwardNominees((prev) => prev.map((n) => updatedNoms.find((u) => u.id === n.id) || n));
      if (updatedCamp) setAwardsCampaigns((prev) => prev.map((c) => (c.id === campaignId ? updatedCamp : c)));

      const res = await pushCollectionsToSupabase({
        award_categories: updatedCats.map((c) => ({ ...(c as unknown as Record<string, unknown>), id: c.id })),
        award_nominees: updatedNoms.map((n) => ({ ...(n as unknown as Record<string, unknown>), id: n.id })),
        ...(updatedCamp ? { awards_campaigns: [{ ...(updatedCamp as unknown as Record<string, unknown>), id: campaignId }] } : {}),
      });
      if (!res.ok) throw new Error(res.error || 'Could not publish award winners to Supabase.');
      logAdminAction('Published Award Winners', 'awards_campaign', campaignId, `${winnerNomineeIds.size} winners`);
      return;
    }

    try {
      const batch = writeBatch(db);

      cats.forEach((cat) => {
        const explicitWinner = categoryWinnersMap?.[cat.id] || cat.winnerNomineeId;
        const catNominees = noms
          .filter((n) => n.categoryId === cat.id)
          .sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0));
        const selectedWinnerId = explicitWinner || catNominees[0]?.id;
        if (selectedWinnerId) {
          winnerNomineeIds.add(selectedWinnerId);
          batch.update(doc(db, 'award_categories', cat.id), {
            winnerNomineeId: selectedWinnerId,
            updatedAt: serverTimestamp(),
          });
        }
      });

      awardNominees
        .filter((n) => n.campaignId === campaignId)
        .forEach((nom) => {
          const shouldWin = winnerNomineeIds.has(nom.id);
          if (Boolean(nom.isWinner) !== shouldWin) {
            batch.update(doc(db, 'award_nominees', nom.id), {
              isWinner: shouldWin,
              updatedAt: serverTimestamp(),
            });
          }
        });

      batch.update(doc(db, 'awards_campaigns', campaignId), {
        resultsPublished: true,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      logAdminAction('Published Award Winners', 'awards_campaign', campaignId, `${winnerNomineeIds.size} winners`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `awards_campaigns/${campaignId}`);
    }
  };

  const adminSaveAwardSettings = async (updates: Partial<AwardSettings>) => {
    if (!firebaseUser || !isAdmin) throw new Error('Administrator sign-in required.');
    const nextIso = new Date().toISOString();
    const nextObj: AwardSettings = {
      id: 'global',
      defaultNominationFeeZmw: Math.max(0, Number(updates.defaultNominationFeeZmw ?? awardSettings.defaultNominationFeeZmw ?? 20)),
      defaultVotePriceZmw: Math.max(0, Number(updates.defaultVotePriceZmw ?? awardSettings.defaultVotePriceZmw ?? 5)),
      currency: 'ZMW',
      allowFreeNominationsDefault: Boolean(updates.allowFreeNominationsDefault ?? awardSettings.allowFreeNominationsDefault),
      allowFreeVotingDefault: Boolean(updates.allowFreeVotingDefault ?? awardSettings.allowFreeVotingDefault),
      updatedBy: firebaseUser.email || firebaseUser.uid,
      updatedAt: nextIso,
    };
    if (FIRESTORE_CATALOG_DISCONNECTED) {
      setAwardSettings(nextObj);
      const res = await pushCollectionsToSupabase({
        app_settings: [
          {
            ...(nextObj as unknown as Record<string, unknown>),
            id: 'award_settings',
          },
        ],
      });
      if (!res.ok) throw new Error(res.error || 'Could not save award settings to Supabase.');
      logAdminAction('Saved Global Award Settings', 'app_settings', 'award_settings');
      return;
    }
    const next: Record<string, unknown> = cleanObjectDeep({
      id: 'global',
      ...nextObj,
      updatedAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'award_settings', 'global'), next);
      logAdminAction('Saved Global Award Settings', 'award_settings', 'global');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'award_settings/global');
    }
  };

  // Supabase Real-Time Sync & Automatic Catalog Fallback across all 17 live tables
  useEffect(() => {
    let active = true;
    const preserveMediaFields = (
      existing: Record<string, unknown>,
      merged: Record<string, unknown>
    ): Record<string, unknown> => {
      const out = { ...merged };
      for (const field of ['avatarUrl', 'coverUrl'] as const) {
        const exVal = typeof existing[field] === 'string' ? existing[field].trim() : '';
        const incVal = typeof out[field] === 'string' ? out[field].trim() : '';
        if (!exVal) continue;
        if (!incVal) {
          out[field] = exVal;
        } else {
          const exIsCdn = /^https?:\/\/[^/]+\.supabase\.co\/storage\//i.test(exVal);
          const incIsCdn = /^https?:\/\/[^/]+\.supabase\.co\/storage\//i.test(incVal);
          if (exIsCdn && !incIsCdn) out[field] = exVal;
        }
      }
      return out;
    };

    const parseAnyTsMs = (val: unknown): number => {
      if (typeof val === 'string') {
        const ms = Date.parse(val);
        return Number.isNaN(ms) ? 0 : ms;
      }
      if (val && typeof val === 'object') {
        const obj = val as { toDate?: () => Date; seconds?: number; _seconds?: number };
        if (typeof obj.toDate === 'function') {
          try {
            return obj.toDate().getTime();
          } catch {
            return 0;
          }
        }
        const sec =
          typeof obj.seconds === 'number'
            ? obj.seconds
            : typeof obj._seconds === 'number'
              ? obj._seconds
              : null;
        if (sec !== null && Number.isFinite(sec)) return sec * 1000;
      }
      return 0;
    };

    const mergeById = <T extends { id?: string; uid?: string }>(
      prev: T[],
      incoming: T[],
      keyField: 'id' | 'uid' = 'id'
    ): T[] => {
      if (!incoming.length) return prev;
      const map = new Map<string, T>();
      for (const item of prev) {
        const k = String(item[keyField] || '');
        if (k) map.set(k, item);
      }
      for (const item of incoming) {
        const k = String(item[keyField] || '');
        if (!k) continue;
        if (!map.has(k)) {
          map.set(k, item);
        } else {
          const existing = map.get(k) as Record<string, unknown>;
          const next = item as Record<string, unknown>;
          const existingTs = parseAnyTsMs(existing.updatedAt || existing.createdAt);
          const nextTs = parseAnyTsMs(next.updatedAt || next.createdAt);
          const baseMerged = nextTs >= existingTs ? { ...existing, ...next } : { ...next, ...existing };
          const preserved =
            keyField === 'uid' ? preserveMediaFields(existing, baseMerged) : baseMerged;
          map.set(k, preserved as T);
        }
      }
      return Array.from(map.values());
    };

    const applyUpsert = <T extends { id?: string; uid?: string }>(
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      record: T,
      keyField: 'id' | 'uid' = 'id'
    ) => {
      const k = String(record[keyField] || '');
      if (!k) return;
      setter((prev) => {
        const idx = prev.findIndex((item) => String(item[keyField] || '') === k);
        if (idx === -1) return [record, ...prev];
        const next = prev.slice();
        const combined = { ...prev[idx], ...record };
        next[idx] =
          keyField === 'uid'
            ? (preserveMediaFields(
                prev[idx] as unknown as Record<string, unknown>,
                combined as unknown as Record<string, unknown>
              ) as T)
            : combined;
        return next;
      });
    };

    const applyDelete = <T extends { id?: string; uid?: string }>(
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      id: string,
      keyField: 'id' | 'uid' = 'id'
    ) => {
      setter((prev) => prev.filter((item) => String(item[keyField] || '') !== id));
    };

    const applySettingRow = (id: string, record: Record<string, unknown>) => {
      if (id === 'admin_settings') {
        const incomingTs = Date.parse(String(record.updatedAt || '')) || 0;
        if (incomingTs > 0 && adminSettingsUpdatedAtMsRef.current > incomingTs) {
          return;
        }
        setAdminSettings((prev) => {
          const incoming = record as Partial<AdminSettings>;
          const protectedKeys: Array<'logoUrl' | 'faviconUrl' | 'heroBannerUrl' | 'backgroundImageUrl' | 'playerLogoUrl'> = [
            'logoUrl',
            'faviconUrl',
            'heroBannerUrl',
            'backgroundImageUrl',
            'playerLogoUrl',
          ];
          const keepImages: Partial<AdminSettings> = {};
          for (const key of protectedKeys) {
            const prevVal = typeof prev[key] === 'string' ? prev[key]!.trim() : '';
            const incVal = typeof incoming[key] === 'string' ? incoming[key]!.trim() : '';
            if (prevVal && !incVal) {
              keepImages[key] = prevVal;
            }
          }
          const next = { ...prev, ...incoming, ...keepImages };
          adminSettingsRef.current = next;
          if (incomingTs > adminSettingsUpdatedAtMsRef.current) {
            adminSettingsUpdatedAtMsRef.current = incomingTs;
          }
          return next;
        });
      } else if (id === 'jingle_settings') {
        setJingleSettings((prev) => ({ ...prev, ...(record as Partial<JingleSettings>) }));
      } else if (id === 'award_settings') {
        setAwardSettings((prev) => ({ ...prev, ...(record as Partial<AwardSettings>) }));
      } else if (id === 'site_metrics') {
        const todayKey = new Date().toISOString().split('T')[0];
        const dailyViews = record.dayKey === todayKey ? Math.max(0, Math.floor(Number(record.dailyViews) || 0)) : 0;
        const totalViews = Math.max(0, Math.floor(Number(record.totalViews) || 0));
        const yesterdayViews = Math.max(0, Math.floor(Number(record.yesterdayViews) || 0));
        const weeklyViews = Math.max(0, Math.floor(Number(record.weeklyViews ?? dailyViews) || 0));
        const monthlyViews = Math.max(0, Math.floor(Number(record.monthlyViews ?? dailyViews) || 0));
        const uniqueVisitors = Math.max(
          0,
          Math.floor(Number(record.uniqueVisitors ?? record.registeredVisitors) || 0)
        );
        const activeVisitors =
          typeof record.activeVisitors === 'number' && Number.isFinite(record.activeVisitors)
            ? Math.max(0, Math.floor(record.activeVisitors))
            : undefined;
        mergeServerSiteMetrics({
          id: 'global',
          totalViews,
          dailyViews,
          yesterdayViews,
          weeklyViews,
          monthlyViews,
          registeredVisitors: uniqueVisitors,
          uniqueVisitors,
          ...(activeVisitors !== undefined ? { activeVisitors } : {}),
          persistence:
            record.persistence === 'supabase' || record.persistence === 'server_disk'
              ? record.persistence
              : undefined,
          dayKey: todayKey,
          updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString(),
        });
      }
    };

    const supabaseHydrationPromise = fetchAllSupabaseCatalog()
      .then((snap) => {
        if (!active) return;
        if (snap.public_profiles?.length) {
          const incomingPubs = snap.public_profiles as unknown as PublicProfile[];
          const incomingArtists = (snap.artist_profiles || []) as unknown as ArtistProfile[];
          // Reconcile each profile's follower/following counts directly from real unique UIDs
          const reverseFollowersByUid = new Map<string, Set<string>>();
          for (const p of incomingPubs) {
            if (Array.isArray(p.followingIds)) {
              for (const tid of p.followingIds) {
                if (typeof tid !== 'string' || !tid.trim()) continue;
                const set = reverseFollowersByUid.get(tid) || new Set<string>();
                set.add(p.uid);
                reverseFollowersByUid.set(tid, set);
              }
            }
          }
          for (const a of incomingArtists) {
            if (Array.isArray(a.followerIds)) {
              const set = reverseFollowersByUid.get(a.uid) || new Set<string>();
              for (const fid of a.followerIds) {
                if (typeof fid === 'string' && fid.trim()) set.add(fid);
              }
              reverseFollowersByUid.set(a.uid, set);
            }
          }
          const artistAvatarByUid = new Map<string, string>();
          for (const a of incomingArtists) {
            const av = typeof a.avatarUrl === 'string' ? a.avatarUrl.trim() : '';
            if (a.uid && av) artistAvatarByUid.set(a.uid, av);
          }
          const pubAvatarByUid = new Map<string, string>();
          for (const p of incomingPubs) {
            const av = typeof p.avatarUrl === 'string' ? p.avatarUrl.trim() : '';
            if (p.uid && av) pubAvatarByUid.set(p.uid, av);
          }
          const reconciledPubs = incomingPubs.map((p) => {
            const hasFollowerArr = Array.isArray(p.followerIds);
            const hasFollowingArr = Array.isArray(p.followingIds);
            const followerSet = new Set<string>([
              ...(hasFollowerArr ? p.followerIds!.filter((x) => typeof x === 'string' && x.trim()) : []),
              ...(reverseFollowersByUid.get(p.uid) || []),
            ]);
            const followingSet = hasFollowingArr
              ? new Set<string>(p.followingIds!.filter((x) => typeof x === 'string' && x.trim()))
              : null;
            const resolvedAvatar =
              (typeof p.avatarUrl === 'string' && p.avatarUrl.trim()) || artistAvatarByUid.get(p.uid) || '';
            return {
              ...p,
              ...(resolvedAvatar ? { avatarUrl: resolvedAvatar } : {}),
              ...(hasFollowerArr ? { followerIds: Array.from(followerSet), followersCount: followerSet.size } : {}),
              ...(followingSet ? { followingIds: Array.from(followingSet), followingCount: followingSet.size } : {}),
            };
          });
          setProfiles((prev) => mergeById(prev, reconciledPubs, 'uid'));
          if (auth.currentUser?.uid) {
            const myRemoteProfile = reconciledPubs.find((p) => p.uid === auth.currentUser?.uid);
            if (myRemoteProfile && Array.isArray(myRemoteProfile.followingIds)) {
              const authoritative = new Set<string>(
                myRemoteProfile.followingIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              );
              setFollowedArtistIds(authoritative);
              writeFollowedIdsLocal(auth.currentUser.uid, authoritative);
            }
            if (myRemoteProfile) {
              setCurrentProfile((prev) =>
                prev && prev.uid === myRemoteProfile.uid
                  ? {
                      ...prev,
                      ...(myRemoteProfile.avatarUrl?.trim() && !prev.avatarUrl?.trim()
                        ? { avatarUrl: myRemoteProfile.avatarUrl.trim() }
                        : {}),
                      followersCount: myRemoteProfile.followersCount,
                      followingCount: myRemoteProfile.followingCount,
                      ...(Array.isArray(myRemoteProfile.followerIds) ? { followerIds: myRemoteProfile.followerIds } : {}),
                      ...(Array.isArray(myRemoteProfile.followingIds) ? { followingIds: myRemoteProfile.followingIds } : {}),
                    }
                  : prev
              );
            }
          }
          if (snap.artist_profiles?.length) {
            const crossFilledArtists = incomingArtists.map((a) => {
              const resolvedAvatar =
                (typeof a.avatarUrl === 'string' && a.avatarUrl.trim()) || pubAvatarByUid.get(a.uid) || '';
              return resolvedAvatar ? { ...a, avatarUrl: resolvedAvatar } : a;
            });
            setArtistProfiles((prev) => mergeById(prev, crossFilledArtists, 'uid'));
          }
        } else if (snap.artist_profiles?.length) {
          setArtistProfiles((prev) =>
            mergeById(prev, snap.artist_profiles as unknown as ArtistProfile[], 'uid')
          );
        }
        if (snap.music_tracks?.length) {
          setRawPublicTracks((prev) => mergeById(prev, snap.music_tracks as unknown as MusicTrack[]));
        }
        if (snap.albums?.length) {
          setRawPublicAlbums((prev) => mergeById(prev, snap.albums as unknown as AlbumItem[]));
        }
        if (snap.playlists?.length) {
          setRawPublicPlaylists((prev) => mergeById(prev, snap.playlists as unknown as PlaylistItem[]));
        }
        if (snap.podcasts?.length) {
          setRawPodcasts((prev) => mergeById(prev, snap.podcasts as unknown as PodcastShow[]));
        }
        if (snap.podcast_episodes?.length) {
          setRawPodcastEpisodes((prev) =>
            mergeById(prev, snap.podcast_episodes as unknown as PodcastEpisode[])
          );
        }
        if (snap.weekly_top_songs?.length) {
          setWeeklyTopSongsStored((prev) =>
            mergeById(prev, snap.weekly_top_songs as unknown as WeeklyTopSongEntry[])
          );
        }
        if (snap.advertisements?.length) {
          setAdvertisements((prev) =>
            mergeById(prev, snap.advertisements as unknown as AdvertisementItem[])
          );
        }
        if (snap.advertising_campaigns?.length) {
          setAds((prev) => mergeById(prev, snap.advertising_campaigns as unknown as AdCampaign[]));
        }
        if (snap.videos?.length) {
          setRawPublicVideos((prev) => mergeById(prev, snap.videos as unknown as VideoItem[]));
        }
        if (snap.feed_posts?.length) {
          setFeedPosts((prev) => mergeById(prev, snap.feed_posts as unknown as FeedPost[]));
        }
        if (snap.hero_banners?.length) {
          setHeroBanners((prev) => mergeById(prev, snap.hero_banners as unknown as HeroBanner[]));
        }
        if (snap.awards_campaigns?.length) {
          setAwardsCampaigns((prev) =>
            mergeById(prev, snap.awards_campaigns as unknown as AwardsCampaign[])
          );
        }
        if (snap.award_categories?.length) {
          setAwardCategories((prev) =>
            mergeById(prev, snap.award_categories as unknown as AwardCategory[])
          );
        }
        if (snap.award_nominees?.length) {
          setAwardNominees((prev) => mergeById(prev, snap.award_nominees as unknown as AwardNominee[]));
        }
        if (snap.app_settings?.length) {
          for (const row of snap.app_settings) {
            const rid = String(row.id || '');
            if (rid) applySettingRow(rid, row);
          }
        }
        let hasAnySupabaseRows = false;
        for (const [tbl, rows] of Object.entries(snap)) {
          if (Array.isArray(rows)) {
            if (rows.length > 0) hasAnySupabaseRows = true;
            supabaseTableHashesRef.current.set(tbl as SupabaseTableName, hashSupabaseRows(rows));
          }
        }
        if (hasAnySupabaseRows) {
          setLoadingCatalog(false);
        }
        lastRemoteSupabaseTsRef.current = Date.now();
        supabaseHydratedRef.current = true;
      })
      .catch(() => {
        // Non-blocking fallback
      });

    const applyServerCatalogPayload = (cat: BootCatalogPayload, replaceAuthoritative: boolean) => {
      const canReplace = (key: string) =>
        replaceAuthoritative && cat.authoritative === true && cat.tablesOk?.[key] === true;

      const mergeOrReplace = <T extends object>(prev: T[], incoming: T[] | undefined, key: string, keyField = 'id'): T[] => {
        if (!Array.isArray(incoming)) return prev;
        if (canReplace(key)) return incoming;
        if (!incoming.length) return prev;
        const map = new Map<string, T>();
        for (const item of prev) {
          const rec = item as Record<string, unknown>;
          const k = String(rec[keyField] || '');
          if (k) map.set(k, item);
        }
        for (const item of incoming) {
          const incRec = item as Record<string, unknown>;
          const k = String(incRec[keyField] || '');
          if (!k) continue;
          const existing = map.get(k);
          if (!existing) {
            map.set(k, item);
          } else {
            const exRec = existing as Record<string, unknown>;
            const exTs = parseAnyTsMs(exRec.updatedAt || exRec.createdAt);
            const incTs = parseAnyTsMs(incRec.updatedAt || incRec.createdAt);
            const mergedRaw: Record<string, unknown> = incTs >= exTs ? { ...exRec, ...incRec } : { ...incRec, ...exRec };
            const merged: Record<string, unknown> =
              keyField === 'uid' ? preserveMediaFields(exRec, mergedRaw) : mergedRaw;
            for (const numKey of ['plays', 'views', 'downloads', 'commentsCount']) {
              if (typeof incRec[numKey] === 'number' || typeof exRec[numKey] === 'number') {
                merged[numKey] = Math.max(Number(incRec[numKey] || 0), Number(exRec[numKey] || 0));
              }
            }
            if (incTs === exTs) {
              for (const voteKey of ['voteCount', 'totalVotes']) {
                if (typeof incRec[voteKey] === 'number' || typeof exRec[voteKey] === 'number') {
                  merged[voteKey] = Math.max(Number(incRec[voteKey] || 0), Number(exRec[voteKey] || 0));
                }
              }
            }
            map.set(k, merged as T);
          }
        }
        return Array.from(map.values());
      };

      if (Array.isArray(cat.profiles) && (cat.profiles.length > 0 || canReplace('profiles'))) {
        setProfiles((prev) => mergeOrReplace(prev, cat.profiles, 'profiles', 'uid'));
      }
      if (Array.isArray(cat.artistProfiles) && (cat.artistProfiles.length > 0 || canReplace('artistProfiles'))) {
        setArtistProfiles((prev) => mergeOrReplace(prev, cat.artistProfiles, 'artistProfiles', 'uid'));
      }
      if (Array.isArray(cat.tracks) && (cat.tracks.length > 0 || canReplace('tracks'))) {
        setRawPublicTracks((prev) => mergeOrReplace(prev, cat.tracks, 'tracks'));
        setAllTracksAdmin((prev) => (prev.length > 0 ? mergeOrReplace(prev, cat.tracks, 'tracks') : prev));
        if (cat.tracks.length > 0) {
          setMyTracks((prev) =>
            prev.map((mine) => {
              const fresh = cat.tracks!.find((x) => x.id === mine.id);
              return fresh ? { ...mine, ...fresh } : mine;
            })
          );
          setCurrentTrack((prev) => {
            if (!prev) return prev;
            const fresh = cat.tracks!.find((x) => x.id === prev.id);
            return fresh ? { ...prev, ...fresh } : prev;
          });
          setQueue((prev) =>
            prev.map((q) => {
              const fresh = cat.tracks!.find((x) => x.id === q.id);
              return fresh ? { ...q, ...fresh } : q;
            })
          );
        }
      }
      if (Array.isArray(cat.albums) && (cat.albums.length > 0 || canReplace('albums'))) {
        setRawPublicAlbums((prev) => mergeOrReplace(prev, cat.albums, 'albums'));
      }
      if (Array.isArray(cat.playlists) && (cat.playlists.length > 0 || canReplace('playlists'))) {
        setRawPublicPlaylists((prev) => mergeOrReplace(prev, cat.playlists, 'playlists'));
      }
      if (Array.isArray(cat.videos) && (cat.videos.length > 0 || canReplace('videos'))) {
        setRawPublicVideos((prev) => mergeOrReplace(prev, cat.videos, 'videos'));
      }
      if (Array.isArray(cat.podcasts) && (cat.podcasts.length > 0 || canReplace('podcasts'))) {
        setRawPodcasts((prev) => mergeOrReplace(prev, cat.podcasts, 'podcasts'));
      }
      if (Array.isArray(cat.podcastEpisodes) && (cat.podcastEpisodes.length > 0 || canReplace('podcastEpisodes'))) {
        setRawPodcastEpisodes((prev) => mergeOrReplace(prev, cat.podcastEpisodes, 'podcastEpisodes'));
      }
      if (Array.isArray(cat.awardsCampaigns) && (cat.awardsCampaigns.length > 0 || canReplace('awardsCampaigns'))) {
        setAwardsCampaigns((prev) => mergeOrReplace(prev, cat.awardsCampaigns, 'awardsCampaigns'));
      }
      if (Array.isArray(cat.awardCategories) && (cat.awardCategories.length > 0 || canReplace('awardCategories'))) {
        setAwardCategories((prev) => mergeOrReplace(prev, cat.awardCategories, 'awardCategories'));
      }
      if (Array.isArray(cat.awardNominees) && (cat.awardNominees.length > 0 || canReplace('awardNominees'))) {
        setAwardNominees((prev) => mergeOrReplace(prev, cat.awardNominees, 'awardNominees'));
      }
      if (Array.isArray(cat.heroBanners) && (cat.heroBanners.length > 0 || canReplace('heroBanners'))) {
        setHeroBanners((prev) => mergeOrReplace(prev, cat.heroBanners, 'heroBanners'));
      }
      if (Array.isArray(cat.advertisements) && (cat.advertisements.length > 0 || canReplace('advertisements'))) {
        setAdvertisements((prev) => mergeOrReplace(prev, cat.advertisements, 'advertisements'));
      }
      if (Array.isArray(cat.ads) && (cat.ads.length > 0 || canReplace('ads'))) {
        setAds((prev) => mergeOrReplace(prev, cat.ads, 'ads'));
      }
      if (Array.isArray(cat.feedPosts) && (cat.feedPosts.length > 0 || canReplace('feedPosts'))) {
        setFeedPosts((prev) => mergeOrReplace(prev, cat.feedPosts, 'feedPosts'));
      }
      if (Array.isArray(cat.weeklyTopSongs) && (cat.weeklyTopSongs.length > 0 || canReplace('weeklyTopSongs'))) {
        setWeeklyTopSongsStored((prev) => mergeOrReplace(prev, cat.weeklyTopSongs, 'weeklyTopSongs'));
      }
      if (Array.isArray(cat.appSettings)) {
        for (const row of cat.appSettings) {
          const rid = String(row.id || '');
          if (rid) applySettingRow(rid, row);
        }
      }
    };

    const applyEngagementData = (engData: { counts?: ServerEngagementCounts } | null) => {
      if (!engData?.counts) return;
      const counts = engData.counts;
      const applyEng = <T extends { id: string; plays?: number; views?: number; downloads?: number; likes?: number; commentsCount?: number }>(
        bucketName: ServerEngagementBucket,
        prev: T[],
        bucket?: Record<string, ServerEngagementEntry>
      ): T[] => {
        if (!bucket) return prev;
        return prev.map((item) => {
          const rec = bucket[item.id];
          if (!rec) return item;
          return {
            ...item,
            ...(typeof rec.plays === 'number'
              ? { plays: rec.adminPlaysOverride ? rec.plays : Math.max(Number(item.plays || 0), rec.plays) }
              : {}),
            ...(typeof rec.views === 'number'
              ? { views: rec.adminViewsOverride ? rec.views : Math.max(Number(item.views || 0), rec.views) }
              : {}),
            ...(typeof rec.downloads === 'number' ? { downloads: Math.max(Number(item.downloads || 0), rec.downloads) } : {}),
            ...(typeof rec.likes === 'number'
              ? { likes: applyServerLikesDelta(bucketName, item.id, Number(item.likes || 0), rec.likes) }
              : {}),
            ...(typeof rec.commentsCount === 'number'
              ? { commentsCount: Math.max(Number(item.commentsCount || 0), rec.commentsCount) }
              : {}),
          };
        });
      };
      if (counts.song) setRawPublicTracks((prev) => applyEng('song', prev, counts.song));
      if (counts.album) setRawPublicAlbums((prev) => applyEng('album', prev, counts.album));
      if (counts.video) setRawPublicVideos((prev) => applyEng('video', prev, counts.video));
      if (counts.podcast) setRawPodcasts((prev) => applyEng('podcast', prev, counts.podcast));
      if (counts.podcast_episode) setRawPodcastEpisodes((prev) => applyEng('podcast_episode', prev, counts.podcast_episode));
      if (counts.feed) setFeedPosts((prev) => applyEng('feed', prev, counts.feed));
      if (counts.fb_post) {
        setFbEngagementByPost((prev) => {
          const next = { ...prev };
          for (const [id, rec] of Object.entries(counts.fb_post!)) {
            const cur = next[id] || { likesCount: 0, commentsCount: 0 };
            next[id] = {
              likesCount:
                typeof rec.likes === 'number'
                  ? applyServerLikesDelta('fb_post', id, cur.likesCount, rec.likes)
                  : cur.likesCount,
              commentsCount: Math.max(cur.commentsCount, Number(rec.commentsCount || 0)),
            };
          }
          return next;
        });
      }
    };

    // Immediately load authoritative server catalog (with engagement merged) — never wait on 17 browser-side Supabase queries
    let retryTimers: number[] = [];
    let serverCatalogLoaded = Boolean(bootCatalogRef.current);
    const loadServerCatalogImmediate = (attempt = 0) => {
      if (!active) return;
      const url = `/api/public/catalog?_=${Date.now()}`;
      fetch(url, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((cat: BootCatalogPayload | null) => {
          if (!active) return;
          if (cat && typeof cat === 'object' && cat.ok !== false) {
            serverCatalogLoaded = true;
            lastRemoteSupabaseTsRef.current = Date.now();
            supabaseHydratedRef.current = true;
            applyServerCatalogPayload(cat, true);
            setLoadingCatalog(false);
          } else if (attempt < 3 && !serverCatalogLoaded) {
            const delay = attempt === 0 ? 1500 : attempt === 1 ? 3500 : 7000;
            const tid = window.setTimeout(() => loadServerCatalogImmediate(attempt + 1), delay);
            retryTimers.push(tid);
          } else {
            setLoadingCatalog(false);
          }
        })
        .catch(() => {
          if (!active) return;
          if (attempt < 3 && !serverCatalogLoaded) {
            const delay = attempt === 0 ? 1500 : attempt === 1 ? 3500 : 7000;
            const tid = window.setTimeout(() => loadServerCatalogImmediate(attempt + 1), delay);
            retryTimers.push(tid);
          } else {
            setLoadingCatalog(false);
          }
        });
    };

    loadServerCatalogImmediate(0);

    // Fetch engagement counts independently so live likes/comments/plays apply immediately
    void fetch('/api/metrics/engagement', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((engData) => {
        if (active && engData) applyEngagementData(engData as { counts?: ServerEngagementCounts });
      })
      .catch(() => {});

    // Also finish direct Supabase hydration independently in the background without blocking UI rendering
    void supabaseHydrationPromise.finally(() => {
      if (active && serverCatalogLoaded) setLoadingCatalog(false);
    });

    let reconcileInFlight = false;
    let lastReconcileTs = 0;
    const reconcileAllFromServer = (force = false) => {
      if (!active || reconcileInFlight) return;
      const now = Date.now();
      if (!force && now - lastReconcileTs < 1_500) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      reconcileInFlight = true;
      lastReconcileTs = now;
      fetch(`/api/public/catalog?fresh=1&_=${now}`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((cat: BootCatalogPayload | null) => {
          if (!active || !cat || typeof cat !== 'object') return;
          lastRemoteSupabaseTsRef.current = Date.now();
          applyServerCatalogPayload(cat, true);
          setLoadingCatalog(false);
          clearStaleLocalDataCaches();
        })
        .catch(() => {})
        .finally(() => {
          reconcileInFlight = false;
        });
    };

    const applyRealtimeMutation = (
      table: SupabaseTableName | 'engagement',
      eventType: 'INSERT' | 'UPDATE' | 'DELETE' | 'REFRESH',
      id: string,
      record: Record<string, unknown> | null
    ) => {
      if (!active) return;
      lastRemoteSupabaseTsRef.current = Date.now();
      if (eventType === 'REFRESH') {
        reconcileAllFromServer(true);
        return;
      }
      if (table === 'engagement' && record) {
        const bucket = String(record.bucket || '');
        const tid = String(record.targetId || id || '');
        if (!tid) return;
        const isOverridePlays = Boolean(record.adminPlaysOverride || record.adminOverride);
        const isOverrideViews = Boolean(record.adminViewsOverride || record.adminOverride);
        const patchCounts = <T extends { id: string; plays?: number; views?: number; downloads?: number; likes?: number; commentsCount?: number }>(
          prev: T[]
        ): T[] =>
          prev.map((item) => {
            if (item.id !== tid) return item;
            return {
              ...item,
              ...(typeof record.plays === 'number'
                ? { plays: isOverridePlays ? record.plays : Math.max(Number(item.plays || 0), record.plays) }
                : {}),
              ...(typeof record.views === 'number'
                ? { views: isOverrideViews ? record.views : Math.max(Number(item.views || 0), record.views) }
                : {}),
              ...(typeof record.downloads === 'number' ? { downloads: Math.max(Number(item.downloads || 0), record.downloads) } : {}),
              ...(typeof record.commentsCount === 'number'
                ? { commentsCount: Math.max(Number(item.commentsCount || 0), record.commentsCount) }
                : {}),
            };
          });
        if (bucket === 'song') {
          setRawPublicTracks(patchCounts);
          setAllTracksAdmin(patchCounts);
          setMyTracks(patchCounts);
          setCurrentTrack((prev) => (prev && prev.id === tid ? patchCounts([prev])[0] : prev));
          setQueue(patchCounts);
        }
        else if (bucket === 'album') setRawPublicAlbums(patchCounts);
        else if (bucket === 'video') setRawPublicVideos(patchCounts);
        else if (bucket === 'podcast') setRawPodcasts(patchCounts);
        else if (bucket === 'podcast_episode') setRawPodcastEpisodes(patchCounts);
        else if (bucket === 'feed') setFeedPosts(patchCounts);
        return;
      }

      const isDel = eventType === 'DELETE' || !record;
      clearStaleLocalDataCaches();
      switch (table) {
        case 'public_profiles':
          if (isDel) applyDelete(setProfiles, id, 'uid');
          else {
            const incomingProfile = {
              ...(record as unknown as PublicProfile),
              uid: String((record as { uid?: string }).uid || id),
            };
            applyUpsert(setProfiles, incomingProfile, 'uid');
            setAllUsers((prev) =>
              prev.map((u) =>
                u.uid === incomingProfile.uid
                  ? {
                      ...u,
                      displayName: incomingProfile.displayName || u.displayName,
                      role: incomingProfile.role || u.role,
                    }
                  : u
              )
            );
            if (auth.currentUser?.uid && incomingProfile.uid === auth.currentUser.uid) {
              setCurrentProfile((prev) =>
                prev
                  ? (preserveMediaFields(
                      prev as unknown as Record<string, unknown>,
                      { ...prev, ...incomingProfile } as unknown as Record<string, unknown>
                    ) as unknown as PublicProfile)
                  : incomingProfile
              );
              if (Array.isArray(incomingProfile.followingIds)) {
                const authoritative = new Set<string>(
                  incomingProfile.followingIds.filter(
                    (x): x is string => typeof x === 'string' && x.trim().length > 0
                  )
                );
                setFollowedArtistIds(authoritative);
                writeFollowedIdsLocal(auth.currentUser.uid, authoritative);
              }
            }
          }
          break;
        case 'artist_profiles':
          if (isDel) applyDelete(setArtistProfiles, id, 'uid');
          else applyUpsert(setArtistProfiles, { ...(record as unknown as ArtistProfile), uid: String((record as { uid?: string }).uid || id) }, 'uid');
          break;
        case 'music_tracks':
          if (isDel) {
            applyDelete(setRawPublicTracks, id);
            applyDelete(setAllTracksAdmin, id);
            applyDelete(setMyTracks, id);
            setQueue((prev) => prev.filter((t) => t.id !== id));
          } else {
            const incomingTrack = record as unknown as MusicTrack;
            applyUpsert(setRawPublicTracks, incomingTrack);
            setAllTracksAdmin((prev) => (prev.some((t) => t.id === id) ? prev.map((t) => (t.id === id ? { ...t, ...incomingTrack } : t)) : prev));
            setMyTracks((prev) => (prev.some((t) => t.id === id) ? prev.map((t) => (t.id === id ? { ...t, ...incomingTrack } : t)) : prev));
            setCurrentTrack((prev) => (prev && prev.id === id ? { ...prev, ...incomingTrack } : prev));
            setQueue((prev) => prev.map((t) => (t.id === id ? { ...t, ...incomingTrack } : t)));
            setWeeklyTopSongsStored((prev) =>
              prev.map((w) =>
                w.trackId === id
                  ? {
                      ...w,
                      title: incomingTrack.title || w.title,
                      artistName: incomingTrack.artistName || w.artistName,
                      artistId: incomingTrack.artistId || w.artistId,
                      coverUrl: incomingTrack.coverUrl || w.coverUrl,
                    }
                  : w
              )
            );
          }
          break;
        case 'albums':
          if (isDel) {
            applyDelete(setRawPublicAlbums, id);
            applyDelete(setMyAlbums, id);
          } else {
            const incomingAlbum = record as unknown as AlbumItem;
            applyUpsert(setRawPublicAlbums, incomingAlbum);
            setMyAlbums((prev) => (prev.some((a) => a.id === id) ? prev.map((a) => (a.id === id ? { ...a, ...incomingAlbum } : a)) : prev));
          }
          break;
        case 'playlists':
          if (isDel) {
            applyDelete(setRawPublicPlaylists, id);
            applyDelete(setMyPlaylists, id);
          } else {
            const incomingPl = record as unknown as PlaylistItem;
            applyUpsert(setRawPublicPlaylists, incomingPl);
            setMyPlaylists((prev) => (prev.some((p) => p.id === id) ? prev.map((p) => (p.id === id ? { ...p, ...incomingPl } : p)) : prev));
          }
          break;
        case 'podcasts':
          if (isDel) applyDelete(setRawPodcasts, id);
          else applyUpsert(setRawPodcasts, record as unknown as PodcastShow);
          break;
        case 'podcast_episodes':
          if (isDel) applyDelete(setRawPodcastEpisodes, id);
          else applyUpsert(setRawPodcastEpisodes, record as unknown as PodcastEpisode);
          break;
        case 'weekly_top_songs':
          if (isDel) applyDelete(setWeeklyTopSongsStored, id);
          else applyUpsert(setWeeklyTopSongsStored, record as unknown as WeeklyTopSongEntry);
          break;
        case 'advertisements':
          if (isDel) applyDelete(setAdvertisements, id);
          else applyUpsert(setAdvertisements, record as unknown as AdvertisementItem);
          break;
        case 'advertising_campaigns':
          if (isDel) applyDelete(setAds, id);
          else applyUpsert(setAds, record as unknown as AdCampaign);
          break;
        case 'videos':
          if (isDel) {
            applyDelete(setRawPublicVideos, id);
            applyDelete(setMyVideos, id);
          } else {
            const incomingVid = record as unknown as VideoItem;
            applyUpsert(setRawPublicVideos, incomingVid);
            setMyVideos((prev) => (prev.some((v) => v.id === id) ? prev.map((v) => (v.id === id ? { ...v, ...incomingVid } : v)) : prev));
          }
          break;
        case 'feed_posts':
          if (isDel) applyDelete(setFeedPosts, id);
          else applyUpsert(setFeedPosts, record as unknown as FeedPost);
          break;
        case 'hero_banners':
          if (isDel) applyDelete(setHeroBanners, id);
          else applyUpsert(setHeroBanners, record as unknown as HeroBanner);
          break;
        case 'awards_campaigns':
          if (isDel) applyDelete(setAwardsCampaigns, id);
          else applyUpsert(setAwardsCampaigns, record as unknown as AwardsCampaign);
          break;
        case 'award_categories':
          if (isDel) applyDelete(setAwardCategories, id);
          else applyUpsert(setAwardCategories, record as unknown as AwardCategory);
          break;
        case 'award_nominees':
          if (isDel) applyDelete(setAwardNominees, id);
          else applyUpsert(setAwardNominees, record as unknown as AwardNominee);
          break;
        case 'app_settings':
          if (!isDel && record) applySettingRow(id, record);
          break;
        default:
          break;
      }

      try {
        window.dispatchEvent(
          new CustomEvent('zedvevo:realtime-sync', {
            detail: { table, eventType, id, record },
          })
        );
        if (
          table === 'app_settings' &&
          (id === 'seo_center_live' || id === 'admin_settings' || id.startsWith('seo_center_'))
        ) {
          window.dispatchEvent(
            new CustomEvent('zedvevo:seo-sync', {
              detail: { id, record },
            })
          );
        }
      } catch {
        // Ignore custom event errors
      }
    };

    // Channel 1: Direct Supabase Realtime (postgres_changes across all 17 tables)
    const unsubscribe = subscribeSupabaseRealtime(
      ({ table, eventType, id, record }) => {
        applyRealtimeMutation(table, eventType, id, record);
      },
      (status) => {
        if (active) setSupabaseRealtimeStatus(status);
        if (status === 'SUBSCRIBED') {
          reconcileAllFromServer(false);
        }
      }
    );

    // Channel 2: Server-Sent Events stream from Zedvevo backend (works across all browsers & networks)
    let eventSource: EventSource | null = null;
    let sseHasConnectedOnce = false;
    try {
      if (typeof EventSource !== 'undefined') {
        eventSource = new EventSource('/api/realtime/events');
        eventSource.addEventListener('connected', () => {
          if (sseHasConnectedOnce) {
            reconcileAllFromServer(true);
          }
          sseHasConnectedOnce = true;
        });
        eventSource.addEventListener('update', (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data) as {
              table?: SupabaseTableName | 'engagement' | 'payment_sync';
              eventType?: 'INSERT' | 'UPDATE' | 'DELETE' | 'REFRESH';
              id?: string;
              record?: Record<string, unknown> | null;
            };
            if (!data.table || !data.eventType || !data.id) return;
            if (data.table === 'payment_sync') {
              const rec = data.record;
              if (rec && typeof rec.paymentReference === 'string') {
                const ref = String(rec.paymentReference);
                const cleanPayId = ref.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
                setUploadPayments((prev) => {
                  const idx = prev.findIndex((p) => p.paymentReference === ref || p.id === cleanPayId);
                  if (idx === -1) return prev;
                  const existing = prev[idx];
                  const next = [...prev];
                  const incomingStatus = String(rec.status || existing.status) as UploadPayment['status'];
                  next[idx] = {
                    ...existing,
                    status: existing.status === 'paid' ? 'paid' : incomingStatus,
                    workflowStatus: (rec.workflowStatus as UploadPayment['workflowStatus']) || existing.workflowStatus,
                    failureReason: typeof rec.failureReason === 'string' ? rec.failureReason : existing.failureReason,
                    statusMessage: typeof rec.statusMessage === 'string' ? rec.statusMessage : existing.statusMessage,
                    providerTransactionId:
                      typeof rec.providerTransactionId === 'string'
                        ? rec.providerTransactionId
                        : existing.providerTransactionId,
                    contentId: typeof rec.contentId === 'string' ? rec.contentId : existing.contentId,
                    uploadProgress:
                      typeof rec.uploadProgress === 'number' ? rec.uploadProgress : existing.uploadProgress,
                    verifiedAt: typeof rec.verifiedAt === 'string' ? rec.verifiedAt : existing.verifiedAt,
                    consumedByMedia:
                      typeof rec.consumedByMedia === 'boolean' ? rec.consumedByMedia : existing.consumedByMedia,
                    mediaProcessingFailed:
                      typeof rec.mediaProcessingFailed === 'boolean'
                        ? rec.mediaProcessingFailed
                        : existing.mediaProcessingFailed,
                    mediaError: typeof rec.mediaError === 'string' ? rec.mediaError : existing.mediaError,
                    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
                  };
                  return next;
                });
                window.dispatchEvent(new CustomEvent('zedvevo:payment-sync', { detail: rec }));
              }
              return;
            }
            applyRealtimeMutation(data.table, data.eventType, data.id, data.record ?? null);
          } catch {
            // Ignore malformed frame
          }
        });
      }
    } catch {
      // Non-blocking fallback
    }

    // Channel 3: Cross-tab BroadcastChannel + focus/online/visibilitychange reconciliation
    const onLiveRefreshEvent = () => reconcileAllFromServer(false);
    window.addEventListener('zedvevo:data-refresh', onLiveRefreshEvent);
    let broadcastCh: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        broadcastCh = new window.BroadcastChannel('zedvevo_live_sync');
        broadcastCh.onmessage = (ev: MessageEvent) => {
          reconcileAllFromServer(false);
          try {
            const kind = (ev?.data as { kind?: string } | null)?.kind || 'broadcast';
            window.dispatchEvent(
              new CustomEvent('zedvevo:realtime-sync', {
                detail: { table: 'app_settings', eventType: 'UPDATE', id: kind, record: ev?.data || null },
              })
            );
            if (kind === 'seo' || kind === 'admin_settings') {
              window.dispatchEvent(
                new CustomEvent('zedvevo:seo-sync', { detail: { id: kind, record: ev?.data || null } })
              );
            }
          } catch {
            // Ignore broadcast dispatch error
          }
        };
      }
    } catch {
      // Ignore unsupported BroadcastChannel
    }

    return () => {
      active = false;
      retryTimers.forEach((tid) => window.clearTimeout(tid));
      retryTimers = [];
      unsubscribe();
      try {
        eventSource?.close();
      } catch {
        // Ignore cleanup error
      }
      window.removeEventListener('zedvevo:data-refresh', onLiveRefreshEvent);
      try {
        broadcastCh?.close();
      } catch {
        // Ignore cleanup error
      }
    };
  }, []);

  // Automatically push any unsynced or edited tables & local/vault media to Supabase when signed in as Admin
  const runAutomaticSupabasePush = (forceDelayMs = 800) => {
    if (!isAdmin || !firebaseUser || !supabaseHydratedRef.current) return;
    const msSinceRemote = Date.now() - lastRemoteSupabaseTsRef.current;
    const delayMs = msSinceRemote < 2000 ? Math.max(forceDelayMs, 2100 - msSinceRemote) : forceDelayMs;

    return window.setTimeout(() => {
      if (!isAdmin || !firebaseUser || !supabaseHydratedRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const snapshot = buildSupabaseSnapshot();
      const nextHashes = new Map<SupabaseTableName, string>();
      const changed: Partial<Record<SupabaseTableName, Record<string, unknown>[]>> = {};
      // Award tables, app_settings (logo/favicon/branding), and artist/public profiles are updated explicitly on save;
      // never blindly overwrite them from stale browser memory during background auto-sync.
      const SKIP_AUTO_PUSH_TABLES = new Set<SupabaseTableName>([
        'awards_campaigns',
        'award_categories',
        'award_nominees',
        'app_settings',
        'public_profiles',
        'artist_profiles',
      ]);
      for (const [tbl, rows] of Object.entries(snapshot) as Array<[SupabaseTableName, Record<string, unknown>[] | undefined]>) {
        if (!Array.isArray(rows)) continue;
        const hash = hashSupabaseRows(rows);
        nextHashes.set(tbl, hash);
        if (SKIP_AUTO_PUSH_TABLES.has(tbl)) continue;
        const prevHash = supabaseTableHashesRef.current.get(tbl);
        if (rows.length > 0 && prevHash !== hash) {
          changed[tbl] = rows;
        }
      }
      const changedKeys = Object.keys(changed) as SupabaseTableName[];
      if (changedKeys.length === 0) {
        supabaseTableHashesRef.current = nextHashes;
        setSupabaseAutoSyncStatus((prev) =>
          prev.state === 'idle' ? { ...prev, state: 'synced', error: null } : prev
        );
        return;
      }
      if (supabaseMirrorInFlightRef.current) return;
      supabaseMirrorInFlightRef.current = true;
      setSupabaseAutoSyncStatus((prev) => ({ ...prev, state: 'syncing', error: null }));
      void pushCollectionsToSupabase(changed)
        .then((res) => {
          const syncedAt = new Date().toISOString();
          for (const key of changedKeys) {
            const tableRes = Array.isArray(res.results) ? res.results.find((r) => r.table === key) : undefined;
            if (!tableRes || !tableRes.error) {
              const committedHash = nextHashes.get(key);
              if (committedHash) supabaseTableHashesRef.current.set(key, committedHash);
            } else {
              supabaseTableHashesRef.current.delete(key);
            }
          }
          setSupabaseAutoSyncStatus({
            state: res.ok ? 'synced' : 'error',
            lastSyncedAt: syncedAt,
            lastPushedCount: res.totalPushed || 0,
            error: res.ok ? null : res.error || 'Waiting to retry Supabase sync automatically.',
          });
        })
        .catch((err) => {
          for (const k of changedKeys) {
            supabaseTableHashesRef.current.delete(k);
          }
          setSupabaseAutoSyncStatus((prev) => ({
            ...prev,
            state: 'error',
            error: err instanceof Error ? err.message : 'Waiting to retry Supabase sync automatically.',
          }));
        })
        .finally(() => {
          supabaseMirrorInFlightRef.current = false;
        });
    }, delayMs);
  };

  useEffect(() => {
    if (!isAdmin || !firebaseUser || !supabaseHydratedRef.current) return;
    const timer = runAutomaticSupabasePush(850);
    return () => {
      if (typeof timer === 'number') window.clearTimeout(timer);
    };
  }, [
    isAdmin,
    firebaseUser,
    profiles,
    artistProfiles,
    rawPublicTracks,
    myTracks,
    allTracksAdmin,
    rawPublicAlbums,
    myAlbums,
    rawPublicPlaylists,
    myPlaylists,
    rawPodcasts,
    rawPodcastEpisodes,
    weeklyTopSongsStored,
    advertisements,
    ads,
    rawPublicVideos,
    myVideos,
    feedPosts,
    heroBanners,
    awardsCampaigns,
    awardCategories,
    awardNominees,
    adminSettings,
    jingleSettings,
    awardSettings,
  ]);

  // Automatic background media recovery & periodic Supabase sync retry for Admin (no manual clicks required)
  useEffect(() => {
    if (!isAdmin || !firebaseUser) return;
    let active = true;

    const triggerBackgroundMediaRecovery = async () => {
      if (autoMediaMigrationDoneRef.current || !active) return;
      autoMediaMigrationDoneRef.current = true;
      try {
        // 1. Migrate any disk files to Supabase Storage automatically
        await migrateLocalMediaToSupabase().catch(() => null);
        // 2. Restore any locally cached browser vault audio/artwork whose Supabase CDN URL is missing (404)
        const vaultRecovery = await autoRehydrateMediaFromVault().catch(() => null);
        if (!active || !vaultRecovery || vaultRecovery.restoredCount === 0) return;
        const map = vaultRecovery.restoredByFilename;
        const healField = (url?: string): string | undefined => {
          if (!url || !url.includes('/uploads/')) return url;
          const filePart = url.slice(url.lastIndexOf('/uploads/') + '/uploads/'.length).split('?')[0].split('#')[0];
          return (filePart && map[filePart]) || url;
        };
        setRawPublicTracks((prev) =>
          prev.map((t) => {
            const nextAudio = healField(t.audioUrl) || t.audioUrl;
            const nextOrigAudio = healField(t.originalAudioUrl) || t.originalAudioUrl;
            const nextCover = healField(t.coverUrl) || t.coverUrl;
            const nextOrigCover = healField(t.originalCoverUrl) || t.originalCoverUrl;
            const nextMob = healField(t.mobileThumbnailUrl) || t.mobileThumbnailUrl;
            const nextOg = healField(t.ogImageUrl) || t.ogImageUrl;
            if (
              nextAudio === t.audioUrl &&
              nextOrigAudio === t.originalAudioUrl &&
              nextCover === t.coverUrl &&
              nextOrigCover === t.originalCoverUrl &&
              nextMob === t.mobileThumbnailUrl &&
              nextOg === t.ogImageUrl
            ) {
              return t;
            }
            return {
              ...t,
              audioUrl: nextAudio,
              originalAudioUrl: nextOrigAudio,
              coverUrl: nextCover,
              originalCoverUrl: nextOrigCover,
              mobileThumbnailUrl: nextMob,
              ogImageUrl: nextOg,
              updatedAt: new Date().toISOString(),
            };
          })
        );
      } catch {
        // Non-blocking background recovery
      }
    };

    const recoveryTimer = window.setTimeout(() => {
      void triggerBackgroundMediaRecovery();
      runAutomaticSupabasePush(200);
    }, 1800);

    const periodicTimer = window.setInterval(() => {
      runAutomaticSupabasePush(100);
    }, 30_000);

    const handleOnlineOrFocus = () => {
      runAutomaticSupabasePush(250);
    };
    window.addEventListener('online', handleOnlineOrFocus);
    window.addEventListener('focus', handleOnlineOrFocus);

    return () => {
      active = false;
      window.clearTimeout(recoveryTimer);
      window.clearInterval(periodicTimer);
      window.removeEventListener('online', handleOnlineOrFocus);
      window.removeEventListener('focus', handleOnlineOrFocus);
    };
  }, [isAdmin, firebaseUser]);

  const buildSupabaseSnapshot = (): Partial<Record<SupabaseTableName, Record<string, unknown>[]>> => {
    const isRealUserRecord = (key: string, rec: Record<string, unknown>): boolean => {
      const lowerKey = key.toLowerCase();
      if (
        lowerKey.startsWith('demo_') ||
        lowerKey.startsWith('sample_') ||
        lowerKey.startsWith('mock_') ||
        lowerKey.startsWith('seed_') ||
        lowerKey.startsWith('yt_discover_') ||
        lowerKey.startsWith('youtube_discover_')
      ) {
        return false;
      }
      if (rec.isDemo === true || rec.isMock === true || rec.isSynthetic === true || rec.isGenerated === true) {
        return false;
      }
      return true;
    };

    const preferDurableUrl = (a: unknown, b: unknown): unknown => {
      const sa = typeof a === 'string' ? a.trim() : '';
      const sb = typeof b === 'string' ? b.trim() : '';
      if (!sa) return sb || a;
      if (!sb) return sa;
      const aIsCdn = /^https?:\/\/[^/]+\.supabase\.co\/storage\//i.test(sa);
      const bIsCdn = /^https?:\/\/[^/]+\.supabase\.co\/storage\//i.test(sb);
      if (aIsCdn && !bIsCdn) return sa;
      if (bIsCdn && !aIsCdn) return sb;
      return b;
    };

    const dedupe = <T extends { id?: string; uid?: string }>(lists: T[][], keyField: 'id' | 'uid' = 'id') => {
      const map = new Map<string, Record<string, unknown>>();
      for (const list of lists) {
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const k = String(item[keyField] || '').trim();
          if (!k) continue;
          const rawRec = item as unknown as Record<string, unknown>;
          if (!isRealUserRecord(k, rawRec)) continue;
          const normalized: Record<string, unknown> = {
            ...rawRec,
            id: String((item as { id?: string }).id || k),
          };
          const existing = map.get(k);
          if (!existing) {
            map.set(k, normalized);
          } else {
            const exTs = toMillis(existing.updatedAt || existing.createdAt);
            const nextTs = toMillis(normalized.updatedAt || normalized.createdAt);
            const winner = nextTs >= exTs ? { ...existing, ...normalized } : { ...normalized, ...existing };
            for (const mediaField of [
              'audioUrl',
              'originalAudioUrl',
              'brandedAudioUrl',
              'coverUrl',
              'originalCoverUrl',
              'ogImageUrl',
              'mobileThumbnailUrl',
              'thumbnailUrl',
              'videoUrl',
              'avatarUrl',
            ]) {
              const best = preferDurableUrl(existing[mediaField], normalized[mediaField]);
              if (typeof best === 'string' && best) {
                winner[mediaField] = best;
              }
            }
            map.set(k, winner);
          }
        }
      }
      return Array.from(map.values());
    };

    return {
      public_profiles: dedupe([profiles], 'uid'),
      artist_profiles: dedupe([artistProfiles], 'uid'),
      music_tracks: dedupe([rawPublicTracks, myTracks, allTracksAdmin, tracks]),
      albums: dedupe([rawPublicAlbums, myAlbums, albums]),
      playlists: dedupe([rawPublicPlaylists, myPlaylists, playlists]),
      podcasts: dedupe([rawPodcasts]),
      podcast_episodes: dedupe([rawPodcastEpisodes]),
      // Only push real user/admin-published Weekly Top entries (never auto-computed weeklyTop5)
      weekly_top_songs: dedupe([weeklyTopSongsStored]),
      advertisements: dedupe([advertisements]),
      advertising_campaigns: dedupe([ads]),
      videos: dedupe([rawPublicVideos, myVideos, videos]),
      feed_posts: dedupe([feedPosts]),
      hero_banners: dedupe([heroBanners]),
      awards_campaigns: dedupe([awardsCampaigns]),
      award_categories: dedupe([awardCategories]),
      award_nominees: dedupe([awardNominees]),
      app_settings: [
        { id: 'admin_settings', ...(adminSettings as unknown as Record<string, unknown>) },
        { id: 'jingle_settings', ...(jingleSettings as unknown as Record<string, unknown>) },
        { id: 'award_settings', ...(awardSettings as unknown as Record<string, unknown>) },
      ],
    };
  };

  return (
    <ZedvevoContext.Provider
      value={{
        authReady,
        authVerifying,
        firebaseUser,
        isAuthModalOpen,
        authModalMode,
        authModalError,
        clearAuthModalError,
        openAuthModal,
        closeAuthModal,
        currentProfile,
        currentPrivateUser,
        isAdmin,
        loadingCatalog,
        profiles,
        artistProfiles,
        allUsers,
        tracks,
        myTracks,
        allTracksAdmin,
        albums,
        myAlbums,
        playlists,
        myPlaylists,
        videos,
        myVideos,
        feedPosts,
        podcasts,
        podcastEpisodes,
        allPodcastsAdmin: rawPodcasts,
        allEpisodesAdmin: rawPodcastEpisodes,
        recentEpisodeIds,
        weeklyTop5,
        computedWeeklyRankings,
        weeklyPeriodInfo,
        officialYouTubeStatus,
        officialZedvevoVideos,
        loadingOfficialVideos,
        youtubeUploadJobs,
        youtubeUploadHistory,
        advertisements,
        adAnalyticsEvents,
        ads,
        heroBanners,
        notifications,
        payments,
        uploadRecords,
        uploadPayments,
        uploadProcessingJobs,
        withdrawals,
        adminSettings,
        siteMetrics,
        jingleSettings,
        audioProcessingJobs,
        downloadRecords,
        streamingHistory,
        watchHistory,
        likedVideoIds,
        dislikedVideoIds,
        savedVideoIds,
        likedVideoBookmarks,
        dislikedVideoBookmarks,
        savedVideoBookmarks,
        userVideoPreferences,
        savedPostIds,
        reports,
        adminLogs,
        activityLogs,
        adminsList,
        downloadProgress,
        recentTrackIds,
        sharedRoutePostId,
        sharedRouteTab,
        sharedRouteEntity,
        clearSharedRoute,
        awardsCampaigns,
        awardCategories,
        awardNominees,
        awardSettings,
        awardRegistrations,
        awardVotes,
        awardTransactions,
        youtubeDiscoverVideos,
        loadingYouTubeDiscover,
        loadingMoreYouTubeDiscover,
        youtubeDiscoverHasMore,
        youtubeDiscoverQuery,
        youtubeDiscoverError,
        selectedPlayVideo,
        socialConnections,
        integrationsStatus,
        followedArtistIds,
        likedTrackIds,
        likedAlbumIds,
        likedVideoItemIds,
        likedPodcastIds,
        likedEpisodeIds,
        likedFeedIds,
        unifiedLikes,
        currentTrack,
        isPlaying,
        playbackPhase,
        activeJingleTitle,
        currentTime,
        duration,
        volume,
        playbackRate,
        queue,
        playerMode,
        shuffle,
        repeat,
        playbackError,
        clearPlaybackError,
        signInWithEmail,
        signInWithGoogle,
        completeGoogleOnboarding,
        signUpWithEmail,
        sendPasswordReset,
        resetPasswordFromRecovery,
        setOrUpdateAccountPassword,
        signOutUser,
        updateMyAccountRole,
        updateMyProfile,
        changeUserEmailSecurely,
        recordActivityLog,
        playTrack,
        playPodcastEpisode,
        togglePlay,
        pauseAudioPlayback,
        closePlayer,
        nextTrack,
        previousTrack,
        seekTo,
        skipSeconds,
        setVolumeLevel,
        setPlaybackRateLevel,
        setPlayerMode,
        toggleShuffle,
        toggleRepeat,
        addToQueue,
        removeFromQueue,
        clearQueue,
        assignJingleForUpload,
        uploadTrackRecord,
        deleteTrack,
        updateTrackDetails,
        createAlbum,
        deleteAlbum,
        createPlaylist,
        addTrackToPlaylist,
        removeTrackFromPlaylist,
        deletePlaylist,
        uploadVideoRecord,
        updateVideoDetails,
        createFeedPost,
        fetchPostComments,
        addPostComment,
        toggleSavePost,
        fetchVideoComments,
        addVideoComment,
        shareContent,
        submitContentReport,
        labelAddManagedArtist,
        labelRemoveManagedArtist,
        toggleFollowArtist,
        fetchProfileFollowers,
        fetchProfileFollowing,
        toggleLikeItem,
        likeTrack,
        recordTrackDownload,
        likeVideo,
        toggleLikeVideoBookmark,
        toggleDislikeVideoBookmark,
        toggleSaveVideoBookmark,
        updateUserVideoPreferences,
        toggleVideoChannelNotification,
        downloadVideoMedia,
        downloadCenterTarget,
        openDownloadCenter,
        closeDownloadCenter,
        recordCompletedDownloadMetadata,
        facebookShareTarget,
        openFacebookShare,
        closeFacebookShare,
        buildPublicShareLink,
        metaPublicConfig,
        recordVideoWatch,
        recordVideoView,
        likePost,
        fbEngagementByPost,
        likeFacebookPost,
        fetchFacebookPostComments,
        addFacebookPostComment,
        createUploadRecord,
        createOrUpdateUploadPayment,
        saveUploadProcessingJob,
        initiateLipilaPayment,
        requestWithdrawal,
        refreshOfficialYouTubeStatus,
        refreshIntegrationsStatus,
        syncYouTubeApisRealtime,
        fetchOfficialChannelVideos,
        searchYouTubeDiscover,
        loadMoreYouTubeDiscover,
        openVideoInPlayer,
        clearSelectedPlayVideo,
        lookupYouTubeVideo,
        uploadToCentralZedvevo,
        markNotificationRead,
        markAllNotificationsRead,
        recordAdImpression,
        recordAdClick,
        refreshSiteMetrics,
        refreshAdminDashboardData,
        adminUpdateUserAccount,
        adminUpdateSongFull,
        adminUpdateVideoFull,
        logAdminAction,
        adminConnectOfficialYouTube,
        adminDisconnectOfficialYouTube,
        adminRetryYouTubeJob,
        adminToggleTrackPublished,
        adminSetTrackFlags,
        adminSetVideoFlags,
        adminSetAlbumFeatured,
        adminSetPlaylistEditorial,
        adminDeleteContent,
        adminVerifyArtist,
        adminSetProfileFeatured,
        adminUpdateProfileMedia,
        adminSetUserSuspended,
        adminSetUserRole,
        adminGrantAdminAccess,
        adminRevokeAdminAccess,
        adminResolveReport,
        adminDeleteFeedComment,
        adminDeleteVideoComment,
        adminBroadcastNotification,
        adminSaveJingleSettings,
        adminDeleteJingle,
        adminReprocessTrackJingle,
        adminCreateHeroBanner,
        adminUpdateHeroBanner,
        adminDeleteHeroBanner,
        adminCreateAdCampaign,
        adminToggleAd,
        adminCreateAdvertisement,
        adminUpdateAdvertisement,
        adminToggleAdvertisement,
        adminDeleteAdvertisement,
        adminCreatePodcast,
        adminUpdatePodcast,
        adminDeletePodcast,
        adminCreatePodcastEpisode,
        adminUpdatePodcastEpisode,
        adminDeletePodcastEpisode,
        adminPublishPodcastAnnouncement,
        adminSaveWeeklyTop5,
        adminSaveSettings,
        adminUpdatePaymentStatus,
        adminUpdateWithdrawalStatus,
        adminSaveAwardsCampaign,
        adminSetCampaignStatus,
        adminSetCampaignNominationsOpen,
        adminUpdateArtistProfile,
        adminCreateArtistProfile,
        adminDeleteArtistProfile,
        adminDeleteAwardsCampaign,
        adminSaveAwardCategory,
        adminDeleteAwardCategory,
        adminSaveAwardNominee,
        adminSetAwardNomineeStatus,
        adminAdjustAwardNomineeVotes,
        adminCastAwardVote,
        adminDeleteAwardNominee,
        adminAnnounceAwardWinners,
        adminSaveAwardSettings,
        supabaseRealtimeStatus,
        supabaseAutoSyncStatus,
        buildSupabaseSnapshot,
      }}
    >
      {children}
    </ZedvevoContext.Provider>
  );
};

export const useZedvevo = () => {
  const ctx = useContext(ZedvevoContext);
  if (!ctx) throw new Error('useZedvevo must be used within ZedvevoProvider');
  return ctx;
};
