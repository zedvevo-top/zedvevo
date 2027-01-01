import React, { useState, useEffect, useRef } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import {
  Shield,
  Trash2,
  CheckCircle2,
  Image as ImageIcon,
  DollarSign,
  Palette,
  Layout,
  Sliders,
  Users,
  Music,
  Megaphone,
  History,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Volume2,
  Sparkles,
  Star,
  Ban,
  Download,
  Podcast,
  TrendingUp,
  Video,
  RotateCw,
  Plus,
  Code2,
  Edit3,
  Search,
  Eye,
  Flag,
  MessageSquare,
  HardDrive,
  Send,
  Key,
  Copy,
  Wifi,
  AlertTriangle,
  Power,
  Crown,
  Activity,
  Trophy,
  Tv,
  Share2,
  Globe,
  Database,
  MessageCircle,
  ExternalLink,
  Youtube,
  Smartphone,
  Disc3,
  Mail,
} from 'lucide-react';
import { formatReleasedAgo } from '../../utils/relativeTime';
import { getSupabaseSyncAuthHeaders } from '../../services/supabaseSyncService';
import { useZedvevo, DEFAULT_HOMEPAGE_SECTIONS, SUPER_ADMIN_EMAILS, toMillis } from '../../context/ZedvevoContext';
import type { AdProvider } from '../../types';
import { SmartImage } from '../SmartImage';
import { AdminAwardsSection } from '../admin/AdminAwardsSection';
import { AdminPlayerControlsSection } from '../admin/AdminPlayerControlsSection';
import { AdminAdsterraSection } from '../admin/AdminAdsterraSection';
import { AdminAdsterraRevenueCard } from '../admin/AdminAdsterraRevenueCard';
import { AdminDownloadsSection } from '../admin/AdminDownloadsSection';
import { AdminMetaSection } from '../admin/AdminMetaSection';
import { AdminFacebookPagesSection } from '../admin/AdminFacebookPagesSection';
import { AdminSharingSection } from '../admin/AdminSharingSection';
import { AdminPodcastYouTubeChannels } from '../admin/AdminPodcastYouTubeChannels';
import { AdminSupabaseSection } from '../admin/AdminSupabaseSection';
import { AdminContentManagementSection } from '../admin/AdminContentManagementSection';
import { AdminMembershipAndPushSection } from '../admin/AdminMembershipAndPushSection';
import { AdminAppCreator24Section } from '../admin/AdminAppCreator24Section';
import { AdminRouteNoteSection } from '../admin/AdminRouteNoteSection';
import { AdminSeoCenterSection } from '../admin/AdminSeoCenterSection';
import { AdminAlbumsSection } from '../admin/AdminAlbumsSection';
import heroStageImg from '../../assets/images/hero_zedvevo_stage_1797167434927.jpg';
import {
  uploadDeviceFile,
  generateDefaultJingle,
  readMediaDuration,
  fetchAdminLipilaLedger,
  adminReconcileLipilaReference,
  fetchAdminLipilaConfig,
  saveAdminLipilaConfig,
  testAdminLipilaConnection,
  fetchAdminYouTubeConfig,
  saveAdminYouTubeConfig,
  testAdminYouTubeConnection,
  fetchAdminStorageStats,
  processMediaThumbnailApi,
  fetchMediaMigrationAuditApi,
  runMediaMigrationApi,
  MediaMigrationAudit,
  DEFAULT_YOUTUBE_OAUTH_CLIENT_ID,
  DEFAULT_YOUTUBE_OFFICIAL_HANDLE,
} from '../../services/uploadService';
import {
  getAdminFirebaseLogs,
  clearAdminFirebaseLogs,
  FirestoreErrorInfo,
} from '../../lib/supabaseAuthCompat';
import { SandboxedAdCodeFrame } from '../AdSlot';
import {
  formatCompactMetric,
  formatFollowersMetric,
  formatViewsMetric,
} from '../../utils/formatMetrics';
import {
  AccountRole,
  AdvertisementFormat,
  AdvertisementItem,
  AdvertisementPlacement,
  ContentReport,
  DeviceTargeting,
  FeedComment,
  HomepageSectionConfig,
  LipilaAdminConfig,
  MusicTrack,
  PodcastShow,
  ServerStorageStats,
  VideoComment,
  VideoItem,
  WeeklyTopSongEntry,
  YouTubeAdminConfig,
  ActivityLog,
  AdminLog,
} from '../../types';
import { fetchServerAuditLogs } from '../../services/auditLogService';

export const AdminDashboard: React.FC = () => {
  const {
    isAdmin,
    firebaseUser,
    profiles,
    allUsers,
    artistProfiles,
    tracks,
    allTracksAdmin,
    albums,
    playlists,
    videos,
    feedPosts,
    allPodcastsAdmin,
    allEpisodesAdmin,
    weeklyTop5,
    computedWeeklyRankings,
    weeklyPeriodInfo,
    officialYouTubeStatus,
    youtubeUploadJobs,
    youtubeUploadHistory,
    reports,
    advertisements,
    adAnalyticsEvents,
    heroBanners,
    uploadPayments,
    adminSettings,
    siteMetrics,
    officialZedvevoVideos,
    youtubeDiscoverVideos,
    jingleSettings,
    audioProcessingJobs,
    downloadRecords,
    adminLogs,
    activityLogs,
    adminsList,
    payments,
    refreshSiteMetrics,
    refreshAdminDashboardData,
    adminUpdateUserAccount,
    adminUpdateSongFull,
    adminUpdateVideoFull,
    adminUpdatePaymentStatus,
    adminConnectOfficialYouTube,
    adminDisconnectOfficialYouTube,
    adminRetryYouTubeJob,
    fetchOfficialChannelVideos,
    syncYouTubeApisRealtime,
    fetchPostComments,
    fetchVideoComments,
    adminSetTrackFlags,
    adminSetVideoFlags,
    updateTrackDetails,
    updateVideoDetails,
    adminSetAlbumFeatured,
    adminSetPlaylistEditorial,
    adminDeleteContent,
    adminResolveReport,
    adminDeleteFeedComment,
    adminDeleteVideoComment,
    adminBroadcastNotification,
    adminVerifyArtist,
    adminSetProfileFeatured,
    adminUpdateProfileMedia,
    adminSetUserSuspended,
    adminSetUserRole,
    adminGrantAdminAccess,
    adminRevokeAdminAccess,
    adminSaveJingleSettings,
    adminReprocessTrackJingle,
    adminCreateHeroBanner,
    adminUpdateHeroBanner,
    adminDeleteHeroBanner,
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
  } = useZedvevo();

  const [tab, setTab] = useState<
    | 'overview'
    | 'system_ops'
    | 'video_player'
    | 'awards'
    | 'youtube_central'
    | 'podcasts'
    | 'top5'
    | 'ads'
    | 'branding'
    | 'homepage'
    | 'jingle'
    | 'downloads'
    | 'meta_facebook'
    | 'facebook_pages'
    | 'sharing'
    | 'content'
    | 'reports'
    | 'users'
    | 'finance'
    | 'routenote'
    | 'albums'
    | 'seo_center'
    | 'appcreator24'
    | 'supabase'
    | 'logs'
  >('overview');
  const [statusMessage, setStatusMessage] = useState('');
  const [statusError, setStatusError] = useState('');

  const extractErrorMessage = (err: unknown, fallback: string): string => {
    if (err instanceof Error) {
      const msg = err.message.trim();
      if (msg.startsWith('{') && msg.endsWith('}')) {
        try {
          const parsed = JSON.parse(msg) as { error?: string; path?: string };
          if (parsed?.error) {
            return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
          }
        } catch {
          // keep raw message
        }
      }
      if (msg) return msg;
    }
    return fallback;
  };

  const showSuccess = (message: string) => {
    setStatusError('');
    setStatusMessage(message);
  };

  const showError = (err: unknown, fallback: string) => {
    setStatusMessage('');
    setStatusError(extractErrorMessage(err, fallback));
  };

  const parseFiniteNumber = (
    raw: string,
    fallback: number,
    min = 0,
    max = Number.MAX_SAFE_INTEGER
  ): number => {
    if (raw.trim() === '') return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  };

  // Official @ZedvevoVideos state
  const [ytConnecting, setYtConnecting] = useState(false);
  const [ytSyncing, setYtSyncing] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [ytAutoPublish, setYtAutoPublish] = useState(true);
  const [ytConfigSaving, setYtConfigSaving] = useState(false);
  const [ytAdminConfig, setYtAdminConfig] = useState<YouTubeAdminConfig | null>(null);
  const [ytOfficialHandleInput, setYtOfficialHandleInput] = useState(
    adminSettings.officialYouTubeStatus?.channelHandle || DEFAULT_YOUTUBE_OFFICIAL_HANDLE
  );
  const [ytOauthClientIdInput, setYtOauthClientIdInput] = useState(
    adminSettings.officialYouTubeStatus?.oauthClientId || DEFAULT_YOUTUBE_OAUTH_CLIENT_ID
  );
  const [ytApiKeyInput, setYtApiKeyInput] = useState('');
  const [ytOauthSecretInput, setYtOauthSecretInput] = useState('');
  const [ytRefreshTokenInput, setYtRefreshTokenInput] = useState('');
  const [ytTesting, setYtTesting] = useState(false);
  const [ytTestResult, setYtTestResult] = useState<{
    ok: boolean;
    message: string;
    oauthClientConfigured?: boolean;
  } | null>(null);

  // Server Storage Stats & Broadcast Notification state
  const [storageStats, setStorageStats] = useState<ServerStorageStats | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastTargetUid, setBroadcastTargetUid] = useState('');
  const [broadcastSending, setBroadcastSending] = useState(false);

  // Reports & Comment Moderation state
  const [reportFilter, setReportFilter] = useState<'all' | ContentReport['status']>('open');
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});
  const [expandedPostCommentsId, setExpandedPostCommentsId] = useState<string | null>(null);
  const [postCommentsMap, setPostCommentsMap] = useState<Record<string, FeedComment[]>>({});
  const [expandedVideoCommentsId, setExpandedVideoCommentsId] = useState<string | null>(null);
  const [videoCommentsMap, setVideoCommentsMap] = useState<Record<string, VideoComment[]>>({});
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'artist' | 'creator' | 'label' | 'influencer' | 'listener'>('all');

  // Media Thumbnails & Metadata Migration state
  const [mediaAudit, setMediaAudit] = useState<MediaMigrationAudit | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [migratingMedia, setMigratingMedia] = useState(false);
  const [migrationSummaryMsg, setMigrationSummaryMsg] = useState('');
  const [adminEditingMedia, setAdminEditingMedia] = useState<{
    kind: 'song' | 'video';
    track?: MusicTrack;
    video?: VideoItem;
  } | null>(null);
  const [adminMediaTitle, setAdminMediaTitle] = useState('');
  const [adminMediaDesc, setAdminMediaDesc] = useState('');
  const [adminMediaArtistName, setAdminMediaArtistName] = useState('');
  const [adminMediaArtistId, setAdminMediaArtistId] = useState('');
  const [adminMediaFeaturing, setAdminMediaFeaturing] = useState('');
  const [adminMediaProducer, setAdminMediaProducer] = useState('');
  const [adminMediaAlbum, setAdminMediaAlbum] = useState('');
  const [adminMediaGenre, setAdminMediaGenre] = useState('');
  const [adminMediaReleaseDate, setAdminMediaReleaseDate] = useState('');
  const [adminMediaLyrics, setAdminMediaLyrics] = useState('');
  const [adminMediaChannelName, setAdminMediaChannelName] = useState('');
  const [adminMediaCategory, setAdminMediaCategory] = useState<VideoItem['category']>('music');
  const [adminMediaPublished, setAdminMediaPublished] = useState(true);
  const [adminMediaFeatured, setAdminMediaFeatured] = useState(false);
  const [adminMediaEditorsPick, setAdminMediaEditorsPick] = useState(false);
  const [adminMediaExclusive, setAdminMediaExclusive] = useState(false);
  const [adminMediaRecommended, setAdminMediaRecommended] = useState(false);
  const [adminMediaDownloadPermitted, setAdminMediaDownloadPermitted] = useState(true);
  const [adminMediaPlays, setAdminMediaPlays] = useState('0');
  const [adminMediaThumbFile, setAdminMediaThumbFile] = useState<File | null>(null);
  const [adminMediaThumbPreview, setAdminMediaThumbPreview] = useState('');
  const [adminMediaSaving, setAdminMediaSaving] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    collection: 'musicTracks' | 'videos' | 'feedPosts' | 'albums' | 'playlists';
    id: string;
    title: string;
    subtitle?: string;
    reportId?: string;
  } | null>(null);
  const [confirmDeleteBusy, setConfirmDeleteBusy] = useState(false);
  const [editingUserModal, setEditingUserModal] = useState<{
    uid: string;
    displayName: string;
    username: string;
    email: string;
    role: AccountRole;
    genre: string;
    city: string;
    country: string;
    bio: string;
    followersCount: number;
    verified: boolean;
    featured: boolean;
    isSubscribed: boolean;
    suspended: boolean;
    propagateArtistName: boolean;
    youtubeChannelUrl: string;
    youtubeChannelId?: string;
  } | null>(null);
  const [editingUserSaving, setEditingUserSaving] = useState(false);
  const [ytPreviewLoading, setYtPreviewLoading] = useState(false);
  const [ytPreviewError, setYtPreviewError] = useState('');
  const [ytPreviewResult, setYtPreviewResult] = useState<{
    channel: { id: string; title: string; url: string };
    videos: Array<{ youtubeId: string; title: string; thumbnailUrl: string; viewCount?: number; duration?: string }>;
  } | null>(null);
  const [refreshingSiteViews, setRefreshingSiteViews] = useState(false);
  const [logsSearch, setLogsSearch] = useState('');
  const [logsActionFilter, setLogsActionFilter] = useState('all');
  const [syncingAdminDb, setSyncingAdminDb] = useState(false);
  const [serverActivityLogs, setServerActivityLogs] = useState<ActivityLog[]>([]);
  const [serverAdminLogs, setServerAdminLogs] = useState<AdminLog[]>([]);
  const [refreshingAuditLogs, setRefreshingAuditLogs] = useState(false);
  const [topPages, setTopPages] = useState<Array<{ path: string; label: string; count: number; lastVisitedAt: string }>>([]);
  const [topPagesTotal, setTopPagesTotal] = useState(0);
  const [refreshingTopPages, setRefreshingTopPages] = useState(false);

  const loadTopVisitedPages = async (silent = false) => {
    if (!isAdmin) return;
    if (!silent) setRefreshingTopPages(true);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/analytics/top-pages?limit=12', {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        pages?: Array<{ path: string; label: string; count: number; lastVisitedAt: string }>;
        totalTrackedViews?: number;
      } | null;
      if (data?.ok && Array.isArray(data.pages)) {
        setTopPages(data.pages);
        setTopPagesTotal(Number(data.totalTrackedViews || 0));
      }
    } catch {
      // Non-fatal
    } finally {
      if (!silent) setRefreshingTopPages(false);
    }
  };

  const loadServerAuditLogs = async (silent = false) => {
    if (!isAdmin) return;
    if (!silent) setRefreshingAuditLogs(true);
    try {
      const data = await fetchServerAuditLogs();
      if (data) {
        setServerActivityLogs(data.activityLogs);
        setServerAdminLogs(data.adminLogs);
      }
    } finally {
      if (!silent) setRefreshingAuditLogs(false);
    }
  };

  useEffect(() => {
    if (!isAdmin || tab !== 'overview') return;
    void refreshSiteMetrics(true);
    void loadTopVisitedPages(true);
    const timer = window.setInterval(() => {
      void refreshSiteMetrics(true);
      void loadTopVisitedPages(true);
    }, 8000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, tab, refreshSiteMetrics]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadServerAuditLogs(true);
    if (tab !== 'logs') return;
    const timer = window.setInterval(() => {
      void loadServerAuditLogs(true);
    }, 8000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, tab]);

  // System Operations Control state
  const [sysMaintenanceMode, setSysMaintenanceMode] = useState(Boolean(adminSettings.maintenanceMode));
  const [sysMaintenanceMessage, setSysMaintenanceMessage] = useState(adminSettings.maintenanceMessage || '');
  const [sysAllowRegistrations, setSysAllowRegistrations] = useState(adminSettings.allowRegistrations !== false);
  const [sysAllowSongUploads, setSysAllowSongUploads] = useState(adminSettings.allowSongUploads !== false);
  const [sysAllowVideoUploads, setSysAllowVideoUploads] = useState(adminSettings.allowVideoUploads !== false);
  const [sysAllowFeedPosts, setSysAllowFeedPosts] = useState(adminSettings.allowFeedPosts !== false);
  const [sysAllowComments, setSysAllowComments] = useState(adminSettings.allowComments !== false);
  const [sysEnableYouTubeDiscovery, setSysEnableYouTubeDiscovery] = useState(adminSettings.enableYouTubeDiscovery !== false);
  const [sysShowSiteViewsCounter, setSysShowSiteViewsCounter] = useState(adminSettings.showSiteViewsCounter !== false);
  const [sysShowHeroBanner, setSysShowHeroBanner] = useState(adminSettings.showHeroBanner !== false);
  const [sysShowMostViewedHome, setSysShowMostViewedHome] = useState(adminSettings.showMostViewedHome !== false);
  const [sysRequireUploadFee, setSysRequireUploadFee] = useState(adminSettings.requireUploadFee !== false);
  const [sysDefaultDownloadsEnabled, setSysDefaultDownloadsEnabled] = useState(
    adminSettings.defaultDownloadsEnabled !== false
  );
  const [firebaseDiagLogs, setFirebaseDiagLogs] = useState<FirestoreErrorInfo[]>(() => getAdminFirebaseLogs());
  const [sysOpsSaving, setSysOpsSaving] = useState(false);

  // SMTP Email Delivery & Password Reset state
  interface SmtpStatusPayload {
    configured: boolean;
    source: 'supabase' | 'env' | 'none';
    host: string;
    port: number;
    secure: boolean;
    userMasked: string;
    userRaw: string;
    fromEmail: string;
    fromName: string;
    hasPassword: boolean;
    updatedAt?: string;
    lastTestedAt?: string;
    lastTestOk?: boolean;
    lastTestError?: string;
    supabaseUrl?: string;
    supabaseAdminAuthReady?: boolean;
    remainingChecklist: Array<{ id: string; label: string; done: boolean; detail: string }>;
  }
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatusPayload | null>(null);
  const [smtpLoading, setSmtpLoading] = useState(false);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFromEmail, setSmtpFromEmail] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('Zedvevo');
  const [smtpTestRecipient, setSmtpTestRecipient] = useState('');
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpResult, setSmtpResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [smtpDirty, setSmtpDirty] = useState(false);
  const [adminRealtimeTick, setAdminRealtimeTick] = useState<string>('');

  const loadSmtpStatus = async (silent = false) => {
    if (!isAdmin) return;
    if (!silent) setSmtpLoading(true);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/smtp/status', { headers, cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: SmtpStatusPayload; error?: string };
      if (res.ok && data.status) {
        setSmtpStatus(data.status);
        if (!smtpDirty && !smtpHost) {
          setSmtpHost(data.status.host || '');
          setSmtpPort(String(data.status.port || 587));
          setSmtpSecure(Boolean(data.status.secure));
          setSmtpUser(data.status.userRaw || '');
          setSmtpFromEmail(data.status.fromEmail || '');
          setSmtpFromName(data.status.fromName || 'Zedvevo');
        }
      }
    } catch {
      // ignore non-fatal initial load error
    } finally {
      if (!silent) setSmtpLoading(false);
    }
  };

  const handleSaveSmtpConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmtpSaving(true);
    setSmtpResult(null);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/smtp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          host: smtpHost.trim(),
          port: Number(smtpPort || 587),
          secure: smtpSecure,
          user: smtpUser.trim(),
          pass: smtpPass.trim() || undefined,
          fromEmail: smtpFromEmail.trim(),
          fromName: smtpFromName.trim() || 'Zedvevo',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        verifyOk?: boolean;
        verifyError?: string;
        status?: SmtpStatusPayload;
      };
      if (data.status) setSmtpStatus(data.status);
      if (!res.ok || !data.ok) {
        const msg = data.error || data.verifyError || 'Failed to save SMTP configuration.';
        setSmtpResult({ ok: false, message: msg });
        showError(new Error(msg), msg);
        return;
      }
      setSmtpPass('');
      setSmtpDirty(false);
      if (data.verifyOk) {
        const okMsg = 'SMTP configuration encrypted, saved, and live connection verified!';
        setSmtpResult({ ok: true, message: okMsg });
        showSuccess(okMsg);
      } else {
        const warnMsg = `SMTP settings saved, but live handshake check failed: ${data.verifyError || 'Check Host/Port/App Password.'}`;
        setSmtpResult({ ok: false, message: warnMsg });
        showError(new Error(warnMsg), warnMsg);
      }
    } catch (err) {
      const msg = extractErrorMessage(err, 'Failed to save SMTP configuration.');
      setSmtpResult({ ok: false, message: msg });
      showError(err, msg);
    } finally {
      setSmtpSaving(false);
    }
  };

  const handleTestSmtpDelivery = async () => {
    setSmtpTesting(true);
    setSmtpResult(null);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/smtp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ to: smtpTestRecipient.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        status?: SmtpStatusPayload;
      };
      if (data.status) setSmtpStatus(data.status);
      if (!res.ok || !data.ok) {
        const msg = data.error || data.message || 'SMTP test failed.';
        setSmtpResult({ ok: false, message: msg });
        showError(new Error(msg), msg);
        return;
      }
      const msg = data.message || 'SMTP test succeeded!';
      setSmtpResult({ ok: true, message: msg });
      showSuccess(msg);
    } catch (err) {
      const msg = extractErrorMessage(err, 'SMTP connection test failed.');
      setSmtpResult({ ok: false, message: msg });
      showError(err, msg);
    } finally {
      setSmtpTesting(false);
    }
  };

  // Admin Access Registry form state
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminAccessSaving, setAdminAccessSaving] = useState(false);

  // Lipila Admin Gateway Config state (keys write-only & masked)
  const [lipilaConfig, setLipilaConfig] = useState<LipilaAdminConfig | null>(null);
  const [lipilaEnabled, setLipilaEnabled] = useState(true);
  const [lipilaApiUrl, setLipilaApiUrl] = useState('');
  const [lipilaWebhookUrl, setLipilaWebhookUrl] = useState('');
  const [lipilaMerchantChatId, setLipilaMerchantChatId] = useState('');
  const [lipilaMerchantId, setLipilaMerchantId] = useState('');
  const [lipilaCurrency, setLipilaCurrency] = useState('ZMW');
  const [lipilaVerificationMode, setLipilaVerificationMode] =
    useState<LipilaAdminConfig['verificationMode']>('gateway_and_webhook');
  const [lipilaApiKeyInput, setLipilaApiKeyInput] = useState('');
  const [lipilaApiSecretInput, setLipilaApiSecretInput] = useState('');
  const [lipilaWebhookSecretInput, setLipilaWebhookSecretInput] = useState('');
  const [lipilaSaving, setLipilaSaving] = useState(false);
  const [lipilaTesting, setLipilaTesting] = useState(false);
  const [lipilaTestResult, setLipilaTestResult] = useState<{
    ok: boolean;
    reachable: boolean;
    authenticated: boolean;
    message: string;
    endpoint?: string;
  } | null>(null);

  // Podcast Management state
  const [podTitle, setPodTitle] = useState('');
  const [podHostName, setPodHostName] = useState('');
  const [podHostBio, setPodHostBio] = useState('');
  const [podCategory, setPodCategory] = useState('Music Talk');
  const [podDesc, setPodDesc] = useState('');
  const [podScheduledAt, setPodScheduledAt] = useState('');
  const [podFeatured, setPodFeatured] = useState(false);
  const [podExclusive, setPodExclusive] = useState(false);
  const [podPublished, setPodPublished] = useState(true);
  const [podCoverFile, setPodCoverFile] = useState<File | null>(null);
  const [podHostAvatarFile, setPodHostAvatarFile] = useState<File | null>(null);
  const [editingPodcast, setEditingPodcast] = useState<PodcastShow | null>(null);
  const [podSubmitting, setPodSubmitting] = useState(false);

  const [epPodcastId, setEpPodcastId] = useState('');
  const [epTitle, setEpTitle] = useState('');
  const [epDesc, setEpDesc] = useState('');
  const [epNumber, setEpNumber] = useState('');
  const [epScheduledAt, setEpScheduledAt] = useState('');
  const [epFeatured, setEpFeatured] = useState(false);
  const [epExclusive, setEpExclusive] = useState(false);
  const [epPublished, setEpPublished] = useState(true);
  const [epAudioFile, setEpAudioFile] = useState<File | null>(null);
  const [epCoverFile, setEpCoverFile] = useState<File | null>(null);
  const [epSubmitting, setEpSubmitting] = useState(false);

  const [podAnnouncementText, setPodAnnouncementText] = useState('');
  const [podAnnouncementShow, setPodAnnouncementShow] = useState('');

  // Weekly Top 5 Editor state
  const [top5Draft, setTop5Draft] = useState<WeeklyTopSongEntry[]>([]);
  const [savingTop5, setSavingTop5] = useState(false);

  // Advertising & Analytics state
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [adTitle, setAdTitle] = useState('');
  const [adDescription, setAdDescription] = useState('');
  const [adProvider, setAdProvider] = useState<AdProvider>('Direct');
  const [adPlacement, setAdPlacement] = useState<AdvertisementPlacement>('homepage_hero');
  const [adMediaType, setAdMediaType] = useState<'image' | 'video' | 'html' | 'script'>('image');
  const [adFormat, setAdFormat] = useState<AdvertisementFormat>('banner');
  const [adPublisherId, setAdPublisherId] = useState(adminSettings.adsterraPublisherId || '');
  const [adZoneId, setAdZoneId] = useState('');
  const [adCode, setAdCode] = useState('');
  const [adPriority, setAdPriority] = useState('10');
  const [adDeviceTargeting, setAdDeviceTargeting] = useState<DeviceTargeting>('all');
  const [adTargetUrl, setAdTargetUrl] = useState('');
  const [adTargetSections, setAdTargetSections] = useState('');
  const [adStartDate, setAdStartDate] = useState('');
  const [adEndDate, setAdEndDate] = useState('');
  const [adFreqHours, setAdFreqHours] = useState('0');
  const [adMaxSession, setAdMaxSession] = useState('5');
  const [adCreativeFile, setAdCreativeFile] = useState<File | null>(null);
  const [adSubmitting, setAdSubmitting] = useState(false);
  const [showAdPreview, setShowAdPreview] = useState(false);

  // K12 Lipila Payments Ledger & Reconciliation state
  const [lipilaTransactions, setLipilaTransactions] = useState<
    Array<{
      id: string;
      paymentReference: string;
      providerTransactionId?: string;
      userId: string;
      userEmail: string;
      uploadId: string;
      uploadType: 'song' | 'video';
      title?: string;
      amount: number;
      currency: string;
      paymentMethod: string;
      phoneNumber: string;
      status: string;
      workflowStatus?: string;
      failureReason?: string;
      statusMessage?: string;
      contentId?: string;
      uploadProgress?: number;
      consumedByMedia?: boolean;
      mediaProcessingFailed?: boolean;
      mediaError?: string;
      createdAt: string;
      updatedAt: string;
      verifiedAt?: string;
    }>
  >([]);
  const [lipilaWebhooks, setLipilaWebhooks] = useState<
    Array<{
      id: string;
      paymentReference: string;
      providerTransactionId?: string;
      eventType: string;
      status: string;
      verified: boolean;
      receivedAt: string;
    }>
  >([]);
  const [lipilaSummary, setLipilaSummary] = useState<{
    successful: number;
    failed: number;
    cancelled: number;
    pending: number;
    awaitingProcessing: number;
    completedUploads: number;
    failedUploads: number;
  } | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [reconcilingRef, setReconcilingRef] = useState<string | null>(null);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>('all');

  // Branding state
  const [appName, setAppName] = useState(adminSettings.appName || 'Zedvevo');
  const [appDescription, setAppDescription] = useState(adminSettings.appDescription || 'Music · Videos · Podcasts · Creators');
  const [announcementText, setAnnouncementText] = useState(adminSettings.announcementText || '');
  const [primaryColor, setPrimaryColor] = useState(adminSettings.primaryColor || '#071B3A');
  const [secondaryColor, setSecondaryColor] = useState(adminSettings.secondaryColor || '#102D52');
  const [accentColor, setAccentColor] = useState(adminSettings.accentColor || '#236BCE');
  const [logoUrl, setLogoUrl] = useState(adminSettings.logoUrl || '');
  const [faviconUrl, setFaviconUrl] = useState(adminSettings.faviconUrl || '');
  const [heroBannerUrl, setHeroBannerUrl] = useState(adminSettings.heroBannerUrl || '');
  const [backgroundImageUrl, setBackgroundImageUrl] = useState(adminSettings.backgroundImageUrl || '');
  const [navLabels, setNavLabels] = useState<Record<string, string>>(
    adminSettings.navLabels || {
      home: 'Home',
      music: 'Music',
      videos: 'Videos',
      podcasts: 'Podcasts',
      artists: 'Artists',
      upload: 'Upload',
      library: 'Library',
      profile: 'Profile',
    }
  );
  const [brandingSaving, setBrandingSaving] = useState(false);
  const [uploadingBrandingAsset, setUploadingBrandingAsset] = useState<
    null | 'logoUrl' | 'faviconUrl' | 'heroBannerUrl' | 'backgroundImageUrl'
  >(null);
  const brandingDirtyAssetsRef = useRef<
    Set<'logoUrl' | 'faviconUrl' | 'heroBannerUrl' | 'backgroundImageUrl'>
  >(new Set());
  const [seoMetaTitle, setSeoMetaTitle] = useState(adminSettings.seoMetaTitle || '');
  const [seoMetaDescription, setSeoMetaDescription] = useState(adminSettings.seoMetaDescription || '');
  const [seoKeywords, setSeoKeywords] = useState(adminSettings.seoKeywords || '');
  const [socialWebsite, setSocialWebsite] = useState(adminSettings.socialLinks?.website || '');
  const [socialYoutube, setSocialYoutube] = useState(adminSettings.socialLinks?.youtube || '');
  const [socialInstagram, setSocialInstagram] = useState(adminSettings.socialLinks?.instagram || '');
  const [socialFacebook, setSocialFacebook] = useState(adminSettings.socialLinks?.facebook || '');
  const [socialTiktok, setSocialTiktok] = useState(adminSettings.socialLinks?.tiktok || '');
  const [whatsappNumber, setWhatsappNumber] = useState(adminSettings.socialLinks?.whatsapp || '');
  const [whatsappHelpEnabled, setWhatsappHelpEnabled] = useState(
    adminSettings.socialLinks?.helpEnabled !== false
  );
  const [whatsappHelpLabel, setWhatsappHelpLabel] = useState(
    adminSettings.socialLinks?.helpLabel || 'WhatsApp Support'
  );
  const [whatsappHelpMessage, setWhatsappHelpMessage] = useState(
    adminSettings.socialLinks?.helpMessage ||
      'Hello Zedvevo Support, I need assistance with the Zedvevo platform.'
  );

  // Homepage Manager state
  const [sections, setSections] = useState<HomepageSectionConfig[]>(
    adminSettings.homepageSections?.length ? adminSettings.homepageSections : DEFAULT_HOMEPAGE_SECTIONS
  );
  const [visibilitySaving, setVisibilitySaving] = useState(false);
  const [layoutSaving, setLayoutSaving] = useState(false);
  const [bannerCreating, setBannerCreating] = useState(false);
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerBadge, setBannerBadge] = useState('Featured');
  const [bannerTarget, setBannerTarget] = useState<'home' | 'music' | 'videos' | 'podcasts' | 'feed'>('music');
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState('');
  const [updatingBannerId, setUpdatingBannerId] = useState<string | null>(null);
  const [updatingUserPhotoUid, setUpdatingUserPhotoUid] = useState<string | null>(null);

  useEffect(() => {
    if (!bannerFile) {
      setBannerPreviewUrl('');
      return;
    }
    const objUrl = URL.createObjectURL(bannerFile);
    setBannerPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [bannerFile]);

  // Jingle Center state
  const [jingleEnabled, setJingleEnabled] = useState(jingleSettings.enabled);
  const [jingleUrl, setJingleUrl] = useState(jingleSettings.jingleUrl || '');
  const [jingleName, setJingleName] = useState(jingleSettings.jingleName || '');
  const [jinglePosition, setJinglePosition] = useState<'beginning' | 'end' | 'both'>(jingleSettings.position || 'beginning');
  const [jingleOffsetSec, setJingleOffsetSec] = useState(String(jingleSettings.offsetSec ?? 0));
  const [jingleVolume, setJingleVolume] = useState(String(jingleSettings.volume ?? 0.72));
  const [jingleBusy, setJingleBusy] = useState(false);
  const [jingleSaving, setJingleSaving] = useState(false);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);

  // Pricing state
  const [songFee, setSongFee] = useState(String(adminSettings.songPublishFeeZmw ?? 12));
  const [videoFee, setVideoFee] = useState(
    String(adminSettings.videoPublishFeeZmw ?? adminSettings.songPublishFeeZmw ?? 12)
  );
  const [albumFee, setAlbumFee] = useState(String(adminSettings.albumPublishFeeZmw ?? 75));
  const [distributionFee, setDistributionFee] = useState(String(adminSettings.distributionFeeZmw ?? 150));
  const [annualFee, setAnnualFee] = useState(String(adminSettings.annualPlanFeeZmw));
  const [commission, setCommission] = useState(String(adminSettings.platformCommissionPct));
  const [popunderUrl, setPopunderUrl] = useState(adminSettings.adsterraPopunderUrl || '');
  const [financeSaving, setFinanceSaving] = useState(false);
  const [overviewPricingSaving, setOverviewPricingSaving] = useState(false);

  // Content Sub-tab
  const [contentSub, setContentSub] = useState<'editor' | 'tracks' | 'albums' | 'playlists' | 'videos' | 'feed'>('tracks');

  useEffect(() => {
    setAppName(adminSettings.appName || 'Zedvevo');
    setAppDescription(adminSettings.appDescription || 'Music · Videos · Podcasts · Creators');
    setAnnouncementText(adminSettings.announcementText || '');
    setPrimaryColor(adminSettings.primaryColor || '#071B3A');
    setSecondaryColor(adminSettings.secondaryColor || '#102D52');
    setAccentColor(adminSettings.accentColor || '#236BCE');
    if (!brandingDirtyAssetsRef.current.has('logoUrl')) {
      setLogoUrl(adminSettings.logoUrl || '');
    }
    if (!brandingDirtyAssetsRef.current.has('faviconUrl')) {
      setFaviconUrl(adminSettings.faviconUrl || '');
    }
    if (!brandingDirtyAssetsRef.current.has('heroBannerUrl')) {
      setHeroBannerUrl(adminSettings.heroBannerUrl || '');
    }
    if (!brandingDirtyAssetsRef.current.has('backgroundImageUrl')) {
      setBackgroundImageUrl(adminSettings.backgroundImageUrl || '');
    }
    setSeoMetaTitle(adminSettings.seoMetaTitle || '');
    setSeoMetaDescription(adminSettings.seoMetaDescription || '');
    setSeoKeywords(adminSettings.seoKeywords || '');
    setSocialWebsite(adminSettings.socialLinks?.website || '');
    setSocialYoutube(adminSettings.socialLinks?.youtube || '');
    setSocialInstagram(adminSettings.socialLinks?.instagram || '');
    setSocialFacebook(adminSettings.socialLinks?.facebook || '');
    setSocialTiktok(adminSettings.socialLinks?.tiktok || '');
    setWhatsappNumber(adminSettings.socialLinks?.whatsapp || '');
    setWhatsappHelpEnabled(adminSettings.socialLinks?.helpEnabled !== false);
    setWhatsappHelpLabel(adminSettings.socialLinks?.helpLabel || 'WhatsApp Support');
    setWhatsappHelpMessage(
      adminSettings.socialLinks?.helpMessage ||
        'Hello Zedvevo Support, I need assistance with the Zedvevo platform.'
    );
    if (adminSettings.navLabels) setNavLabels(adminSettings.navLabels);
    if (adminSettings.homepageSections?.length) setSections(adminSettings.homepageSections);
    setSongFee(String(adminSettings.songPublishFeeZmw ?? 12));
    setVideoFee(String(adminSettings.videoPublishFeeZmw ?? adminSettings.songPublishFeeZmw ?? 12));
    setAlbumFee(String(adminSettings.albumPublishFeeZmw ?? 75));
    setDistributionFee(String(adminSettings.distributionFeeZmw ?? 150));
    setAnnualFee(String(adminSettings.annualPlanFeeZmw));
    setCommission(String(adminSettings.platformCommissionPct));
    setPopunderUrl(adminSettings.adsterraPopunderUrl || '');
    setSysMaintenanceMode(Boolean(adminSettings.maintenanceMode));
    setSysMaintenanceMessage(adminSettings.maintenanceMessage || '');
    setSysAllowRegistrations(adminSettings.allowRegistrations !== false);
    setSysAllowSongUploads(adminSettings.allowSongUploads !== false);
    setSysAllowVideoUploads(adminSettings.allowVideoUploads !== false);
    setSysAllowFeedPosts(adminSettings.allowFeedPosts !== false);
    setSysAllowComments(adminSettings.allowComments !== false);
    setSysEnableYouTubeDiscovery(adminSettings.enableYouTubeDiscovery !== false);
    setSysShowSiteViewsCounter(adminSettings.showSiteViewsCounter !== false);
    setSysShowHeroBanner(adminSettings.showHeroBanner !== false);
    setSysShowMostViewedHome(adminSettings.showMostViewedHome !== false);
    setSysRequireUploadFee(adminSettings.requireUploadFee !== false);
    setSysDefaultDownloadsEnabled(adminSettings.defaultDownloadsEnabled !== false);
  }, [adminSettings]);

  useEffect(() => {
    setJingleEnabled(jingleSettings.enabled);
    setJingleUrl(jingleSettings.jingleUrl || '');
    setJingleName(jingleSettings.jingleName || '');
    setJinglePosition(jingleSettings.position || 'beginning');
    setJingleOffsetSec(String(jingleSettings.offsetSec ?? 0));
    setJingleVolume(String(jingleSettings.volume ?? 0.72));
  }, [jingleSettings]);

  useEffect(() => {
    if (weeklyTop5.length > 0) {
      setTop5Draft(weeklyTop5.slice(0, 5));
    } else if (computedWeeklyRankings.length > 0) {
      setTop5Draft(computedWeeklyRankings.slice(0, 5));
    }
  }, [weeklyTop5, computedWeeklyRankings]);

  useEffect(() => {
    if (!epPodcastId && allPodcastsAdmin.length > 0) {
      setEpPodcastId(allPodcastsAdmin[0].id);
    }
  }, [allPodcastsAdmin, epPodcastId]);

  const loadLipilaLedger = async () => {
    if (!isAdmin) return;
    setLedgerLoading(true);
    try {
      const ledger = await fetchAdminLipilaLedger();
      setLipilaTransactions(ledger.transactions || []);
      setLipilaWebhooks(ledger.webhooks || []);
      setLipilaSummary(ledger.summary || null);
    } catch (err) {
      showError(err, 'Unable to fetch Lipila ledger.');
    } finally {
      setLedgerLoading(false);
    }
  };

  const loadStorageStats = async () => {
    if (!isAdmin) return;
    setStorageLoading(true);
    try {
      const stats = (await fetchAdminStorageStats()) as ServerStorageStats;
      setStorageStats(stats);
    } catch {
      // non-critical telemetry card
    } finally {
      setStorageLoading(false);
    }
  };

  const loadLipilaGatewayConfig = async () => {
    if (!isAdmin) return;
    try {
      const cfg = (await fetchAdminLipilaConfig()) as LipilaAdminConfig;
      setLipilaConfig(cfg);
      setLipilaEnabled(Boolean(cfg.enabled));
      setLipilaApiUrl(cfg.apiUrl || '');
      setLipilaWebhookUrl(cfg.webhookUrl || '');
      setLipilaMerchantChatId(cfg.merchantChatId || '');
      setLipilaMerchantId(cfg.merchantId || '');
      setLipilaCurrency(cfg.currency || 'ZMW');
      setLipilaVerificationMode(cfg.verificationMode || 'gateway_and_webhook');
    } catch (err) {
      setLipilaTestResult({
        ok: false,
        reachable: false,
        authenticated: false,
        message: extractErrorMessage(err, 'Unable to load Lipila gateway configuration.'),
      });
    }
  };

  useEffect(() => {
    if (!isAdmin || !firebaseUser?.uid) return;
    if (tab === 'overview') {
      void loadStorageStats();
      void loadLipilaLedger();
    } else if (tab === 'youtube_central') {
      void fetchAdminYouTubeConfig()
        .then((res) => {
          setYtAdminConfig(res);
          setYtAutoPublish(Boolean(res.autoPublishYouTube ?? res.autoPublishEnabled));
          setYtOfficialHandleInput(
            res.officialHandle || adminSettings.officialYouTubeStatus?.channelHandle || DEFAULT_YOUTUBE_OFFICIAL_HANDLE
          );
          setYtOauthClientIdInput(
            res.oauthClientId || adminSettings.officialYouTubeStatus?.oauthClientId || DEFAULT_YOUTUBE_OAUTH_CLIENT_ID
          );
          if (res.persistenceWarning) {
            setYtTestResult({ ok: false, message: res.persistenceWarning });
          }
        })
        .catch((err) => {
          const msg = extractErrorMessage(err, 'Unable to load YouTube configuration from server.');
          setYtAutoPublish(adminSettings.autoPublishYouTube !== false);
          setYtOfficialHandleInput(
            adminSettings.officialYouTubeStatus?.channelHandle || DEFAULT_YOUTUBE_OFFICIAL_HANDLE
          );
          setYtOauthClientIdInput(
            adminSettings.officialYouTubeStatus?.oauthClientId || DEFAULT_YOUTUBE_OAUTH_CLIENT_ID
          );
          setYtTestResult({
            ok: false,
            message: `${msg} You can click "Force Configure & Sync" to write Zedvevo defaults to persistent storage.`,
          });
        });
    } else if (tab === 'finance') {
      void loadLipilaLedger();
      void loadLipilaGatewayConfig();
      void refreshAdminDashboardData();
    } else if (tab === 'system_ops' || tab === 'supabase') {
      setFirebaseDiagLogs(getAdminFirebaseLogs());
      void loadSmtpStatus(false);
    } else if (tab === 'content') {
      void loadMediaMigrationAudit();
      void refreshAdminDashboardData();
    } else if (tab === 'users' || tab === 'logs' || tab === 'reports') {
      void refreshAdminDashboardData();
    }
  }, [tab, isAdmin, firebaseUser?.uid]);

  // Real-time SSE + BroadcastChannel + Supabase live sync across all Admin Dashboard views
  useEffect(() => {
    if (!isAdmin || !firebaseUser?.uid) return;
    let debounceTimer: number | null = null;
    const onRealtimeSync = () => {
      setAdminRealtimeTick(new Date().toLocaleTimeString());
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void refreshAdminDashboardData();
        if (tab === 'overview') {
          void loadStorageStats();
          void loadLipilaLedger();
          void loadTopVisitedPages(true);
        } else if (tab === 'finance') {
          void loadLipilaLedger();
        } else if (tab === 'system_ops' || tab === 'supabase') {
          void loadSmtpStatus(true);
        } else if (tab === 'logs') {
          void loadServerAuditLogs(true);
        } else if (tab === 'content') {
          void loadMediaMigrationAudit();
        }
      }, 900);
    };
    window.addEventListener('zedvevo:realtime-sync', onRealtimeSync);
    window.addEventListener('zedvevo:data-refresh', onRealtimeSync);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.removeEventListener('zedvevo:realtime-sync', onRealtimeSync);
      window.removeEventListener('zedvevo:data-refresh', onRealtimeSync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, firebaseUser?.uid, tab]);

  // Real-time SSE sync + automatic background check while pending Lipila payments exist
  useEffect(() => {
    if (!isAdmin || tab !== 'finance') return;
    const onPaymentSync = () => {
      void loadLipilaLedger();
    };
    window.addEventListener('zedvevo:payment-sync', onPaymentSync);
    const hasPending = (lipilaSummary?.pending ?? 0) > 0 || lipilaTransactions.some((t) => t.status === 'pending');
    const pollTimer = hasPending
      ? window.setInterval(() => {
          void loadLipilaLedger();
        }, 8000)
      : null;
    return () => {
      window.removeEventListener('zedvevo:payment-sync', onPaymentSync);
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [isAdmin, tab, lipilaSummary?.pending, lipilaTransactions.length]);

  const loadMediaMigrationAudit = async () => {
    if (!isAdmin) return;
    setAuditLoading(true);
    try {
      const audit = await fetchMediaMigrationAuditApi();
      setMediaAudit(audit);
    } catch {
      // ignore initial audit error
    } finally {
      setAuditLoading(false);
    }
  };

  const handleRunMediaMigration = async (mediaType: 'all' | 'song' | 'video' = 'all') => {
    setMigratingMedia(true);
    setMigrationSummaryMsg('');
    try {
      const res = await runMediaMigrationApi({ mediaType, limit: 100 });
      setMigrationSummaryMsg(
        `Migration complete: ${res.updatedSongs} songs & ${res.updatedVideos} videos updated (${res.skipped} already compliant${res.errors > 0 ? `, ${res.errors} skipped with errors` : ''}).`
      );
      await loadMediaMigrationAudit();
      showSuccess(`Catalog thumbnails & metadata migrated (${res.updatedSongs} songs, ${res.updatedVideos} videos).`);
    } catch (err) {
      showError(err, 'Failed to migrate catalog thumbnails.');
    } finally {
      setMigratingMedia(false);
    }
  };

  const handleSaveAdminMediaThumb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEditingMedia) return;
    setAdminMediaSaving(true);
    try {
      if (adminEditingMedia.kind === 'song' && adminEditingMedia.track) {
        const t = adminEditingMedia.track;
        const nextTitle = adminMediaTitle.trim();
        const nextArtist = adminMediaArtistName.trim();
        if (!nextTitle) throw new Error('Song title cannot be empty.');
        if (!nextArtist) throw new Error('Main artist name cannot be empty.');

        let nextCoverUrl = t.coverUrl;
        let nextOriginalCoverUrl = t.originalCoverUrl || t.coverUrl;
        let nextOgUrl = t.ogImageUrl;
        let nextMobileUrl = t.mobileThumbnailUrl;
        let nextVariants = t.thumbnailVariants;

        if (adminMediaThumbFile) {
          if (!adminMediaThumbFile.type.startsWith('image/')) {
            throw new Error('Please upload a valid image file (JPG, PNG, or WebP).');
          }
          if (adminMediaThumbFile.size > 15 * 1024 * 1024) {
            throw new Error('Cover artwork must be 15 MB or smaller.');
          }
          const uploaded = await uploadDeviceFile(adminMediaThumbFile);
          const uploadedUrl = (uploaded.url || '').trim();
          if (!uploadedUrl || uploadedUrl.includes('zedvevo-logo.svg') || uploadedUrl.includes('zedvevo-og.png')) {
            throw new Error('Artwork upload failed — existing cover was kept.');
          }
          const processed = await processMediaThumbnailApi({
            mediaType: 'song',
            sourceImageUrl: uploadedUrl,
            title: nextTitle,
            artistName: nextArtist,
            genre: adminMediaGenre.trim() || t.genre,
          }).catch(() => null);
          nextCoverUrl = uploadedUrl;
          nextOriginalCoverUrl = uploadedUrl;
          nextOgUrl = processed?.ogImageUrl || uploadedUrl;
          nextMobileUrl = processed?.mobileThumbnailUrl || uploadedUrl;
          nextVariants = processed?.thumbnailVariants
            ? { ...processed.thumbnailVariants, cover1000: uploadedUrl }
            : undefined;
        }

        const parsedPlays = Math.max(0, Math.floor(Number(adminMediaPlays) || 0));
        await adminUpdateSongFull(t.id, {
          title: nextTitle,
          artistName: nextArtist,
          ...(adminMediaArtistId.trim() ? { artistId: adminMediaArtistId.trim() } : {}),
          featuring: adminMediaFeaturing.trim(),
          producer: adminMediaProducer.trim(),
          album: adminMediaAlbum.trim(),
          genre: adminMediaGenre.trim() || t.genre,
          releaseDate: adminMediaReleaseDate.trim() || t.releaseDate,
          description: adminMediaDesc.trim(),
          lyrics: adminMediaLyrics,
          plays: parsedPlays,
          isPublished: adminMediaPublished,
          downloadPermitted: adminMediaDownloadPermitted,
          featured: adminMediaFeatured,
          editorsPick: adminMediaEditorsPick,
          exclusive: adminMediaExclusive,
          coverUrl: nextCoverUrl,
          originalCoverUrl: nextOriginalCoverUrl,
          ogImageUrl: nextOgUrl,
          mobileThumbnailUrl: nextMobileUrl,
          thumbnailVariants: nextVariants,
          cleanupReplacedMedia: Boolean(adminMediaThumbFile),
        });
        if (adminMediaThumbPreview) URL.revokeObjectURL(adminMediaThumbPreview);
        setAdminMediaThumbPreview('');
        showSuccess(`Updated "${nextTitle}" by ${nextArtist} (${parsedPlays.toLocaleString()} plays).`);
      } else if (adminEditingMedia.kind === 'video' && adminEditingMedia.video) {
        const v = adminEditingMedia.video;
        let rawUrl = v.thumbnailUrl;
        if (adminMediaThumbFile) {
          const uploaded = await uploadDeviceFile(adminMediaThumbFile);
          rawUrl = uploaded.url;
        }
        const processed = await processMediaThumbnailApi({
          mediaType: 'video',
          sourceImageUrl: rawUrl || undefined,
          sourceVideoUrl: v.videoUrl,
          youtubeId: v.youtubeId,
          title: adminMediaTitle.trim() || v.title,
          artistName: adminMediaArtistName.trim() || v.artistName || v.channelName,
          genre: adminMediaCategory || v.category,
        }).catch(() => null);
        await adminUpdateVideoFull(v.id, {
          title: adminMediaTitle.trim() || v.title,
          artistName: adminMediaArtistName.trim() || v.artistName,
          channelName: adminMediaChannelName.trim() || v.channelName,
          category: adminMediaCategory,
          description: adminMediaDesc.trim(),
          isPublished: adminMediaPublished,
          featured: adminMediaFeatured,
          recommended: adminMediaRecommended,
          downloadPermitted: adminMediaDownloadPermitted,
          thumbnailUrl: processed?.thumbnailUrl || rawUrl,
          ogImageUrl: processed?.ogImageUrl,
          mobileThumbnailUrl: processed?.mobileThumbnailUrl,
          thumbnailVariants: processed?.thumbnailVariants,
        });
        showSuccess(`Updated video "${adminMediaTitle.trim() || v.title}" in database.`);
      }
      setAdminEditingMedia(null);
      setAdminMediaThumbFile(null);
      void loadMediaMigrationAudit();
    } catch (err) {
      showError(err, 'Failed to update media thumbnail.');
    } finally {
      setAdminMediaSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-3">
        <Shield className="w-10 h-10 text-[#C8F900] mx-auto" />
        <h2 className="font-display text-xl font-extrabold text-white">Administrator Access Restricted</h2>
        <p className="text-xs text-zinc-400">
          Only verified platform administrators can access the Zedvevo Master Control Panel.
        </p>
      </div>
    );
  }

  const masterTracks = allTracksAdmin.length > 0 ? allTracksAdmin : tracks;
  const brandedCount = masterTracks.filter((t) => t.jingleApplied && t.brandedAudioUrl).length;
  const pendingJingleCount = masterTracks.length - brandedCount;

  const totalAdImpressions = advertisements.reduce((acc, a) => acc + (a.impressions || 0), 0);
  const totalAdClicks = advertisements.reduce((acc, a) => acc + (a.clicks || 0), 0);
  const overallCtr = totalAdImpressions > 0 ? ((totalAdClicks / totalAdImpressions) * 100).toFixed(2) : '0.00';

  const handleConnectOfficialYT = async () => {
    setYtConnecting(true);
    setStatusMessage('');
    setStatusError('');
    try {
      const res = await adminConnectOfficialYouTube();
      await syncYouTubeApisRealtime();
      showSuccess(
        res.channelVerified
          ? `Connected and verified official @ZedvevoVideos channel (${res.channelTitle || 'Zedvevo Videos'}). Live videos synced in real time.`
          : 'Official YouTube account connected.'
      );
    } catch (err) {
      showError(err, 'Failed to verify official @ZedvevoVideos YouTube OAuth.');
    } finally {
      setYtConnecting(false);
    }
  };

  const handleSyncOfficialYT = async () => {
    setYtSyncing(true);
    try {
      const vids = await fetchOfficialChannelVideos(true);
      await syncYouTubeApisRealtime();
      showSuccess(`Synced ${vids.length} videos from Official Zedvevo Videos in real time.`);
    } catch (err) {
      showError(err, 'Channel video sync failed.');
    } finally {
      setYtSyncing(false);
    }
  };

  const handleToggleAutoPublishYT = async () => {
    setYtConfigSaving(true);
    try {
      const nextVal = !ytAutoPublish;
      const res = await saveAdminYouTubeConfig(nextVal);
      setYtAdminConfig(res);
      const persistedVal = Boolean(res.autoPublishYouTube ?? res.autoPublishEnabled);
      setYtAutoPublish(persistedVal);
      await adminSaveSettings({ autoPublishYouTube: persistedVal }).catch(() => {});
      await syncYouTubeApisRealtime().catch(() => {});
      showSuccess(
        persistedVal
          ? 'Automatic YouTube publishing to @ZedvevoVideos is now ENABLED and synced live.'
          : 'Automatic YouTube publishing is now PAUSED (videos will still save locally on Zedvevo).'
      );
    } catch (err) {
      const msg = extractErrorMessage(err, 'Failed to update YouTube auto-publish setting.');
      setYtTestResult({ ok: false, message: msg });
      showError(err, 'Failed to update YouTube auto-publish setting.');
    } finally {
      setYtConfigSaving(false);
    }
  };

  const syncNonSecretYouTubeAdminSettings = async (params: {
    autoPublishYouTube: boolean;
    officialHandle: string;
    oauthClientId: string;
  }) => {
    const existingYt = adminSettings.officialYouTubeStatus || {
      connected: false,
      channelVerified: false,
      channelHandle: DEFAULT_YOUTUBE_OFFICIAL_HANDLE,
    };
    await adminSaveSettings({
      autoPublishYouTube: params.autoPublishYouTube,
      officialYouTubeStatus: {
        ...existingYt,
        channelHandle: params.officialHandle || DEFAULT_YOUTUBE_OFFICIAL_HANDLE,
        oauthClientId: params.oauthClientId || DEFAULT_YOUTUBE_OAUTH_CLIENT_ID,
        channelTitle: existingYt.channelTitle || 'Zedvevo Videos',
      },
      youtubeSyncVersion: Date.now(),
    });
  };

  const handleSaveYouTubeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setYtConfigSaving(true);
    setYtTestResult(null);
    try {
      const targetHandle = ytOfficialHandleInput.trim() || DEFAULT_YOUTUBE_OFFICIAL_HANDLE;
      const targetClientId = ytOauthClientIdInput.trim() || DEFAULT_YOUTUBE_OAUTH_CLIENT_ID;
      const saved = await saveAdminYouTubeConfig({
        autoPublishEnabled: ytAutoPublish,
        officialHandle: targetHandle,
        oauthClientId: targetClientId,
        apiKey: ytApiKeyInput.trim() || undefined,
        oauthClientSecret: ytOauthSecretInput.trim() || undefined,
        refreshToken: ytRefreshTokenInput.trim() || undefined,
      });
      const reloaded = await fetchAdminYouTubeConfig().catch(() => saved);
      setYtAdminConfig(reloaded);
      const persistedAuto = Boolean(reloaded.autoPublishYouTube ?? reloaded.autoPublishEnabled);
      const persistedHandle = reloaded.officialHandle || targetHandle;
      const persistedClientId = reloaded.oauthClientId || targetClientId;
      setYtAutoPublish(persistedAuto);
      setYtOfficialHandleInput(persistedHandle);
      setYtOauthClientIdInput(persistedClientId);
      setYtApiKeyInput('');
      setYtOauthSecretInput('');
      setYtRefreshTokenInput('');
      await syncNonSecretYouTubeAdminSettings({
        autoPublishYouTube: persistedAuto,
        officialHandle: persistedHandle,
        oauthClientId: persistedClientId,
      }).catch(() => {});

      const [testRes] = await Promise.all([
        testAdminYouTubeConnection().catch((err) => ({
          ok: false,
          message: extractErrorMessage(err, 'YouTube connection test failed.'),
        })),
        syncYouTubeApisRealtime().catch(() => {}),
      ]);

      const warning = saved.persistenceWarning;
      if (warning) {
        if (testRes?.ok) {
          setYtTestResult({
            ok: true,
            message: `${testRes.message} · Note: ${warning}`,
          });
          showSuccess(`YouTube saved to Supabase and verified: ${testRes.message}`);
        } else {
          setYtTestResult({
            ok: false,
            message: `${warning}${testRes?.message ? ` · Check: ${testRes.message}` : ''}`,
          });
          showSuccess('YouTube settings saved to Supabase app_settings (see storage note below).');
        }
      } else {
        setYtTestResult(testRes);
        showSuccess(
          testRes.ok
            ? `YouTube API & OAuth saved and active in real time: ${testRes.message}`
            : `YouTube configuration saved to Supabase persistent storage (${testRes.message})`
        );
      }
    } catch (err) {
      const msg = extractErrorMessage(err, 'Failed to save YouTube configuration.');
      setYtTestResult({ ok: false, message: msg });
      showError(err, 'Failed to save YouTube configuration.');
    } finally {
      setYtConfigSaving(false);
    }
  };

  const handleForceConfigureYouTube = async () => {
    setYtConfigSaving(true);
    setYtTestResult(null);
    setStatusMessage('');
    setStatusError('');

    const targetHandle = ytOfficialHandleInput.trim() || DEFAULT_YOUTUBE_OFFICIAL_HANDLE;
    const targetClientId = ytOauthClientIdInput.trim() || DEFAULT_YOUTUBE_OAUTH_CLIENT_ID;
    let backendSaved: (YouTubeAdminConfig & { ok: boolean }) | null = null;
    let backendError = '';

    try {
      backendSaved = await saveAdminYouTubeConfig({
        force: true,
        autoPublishEnabled: true,
        autoPublishYouTube: true,
        officialHandle: targetHandle,
        oauthClientId: targetClientId,
        apiKey: ytApiKeyInput.trim() || undefined,
        oauthClientSecret: ytOauthSecretInput.trim() || undefined,
        refreshToken: ytRefreshTokenInput.trim() || undefined,
      });
    } catch (err) {
      backendError = extractErrorMessage(err, 'Server endpoint did not accept YouTube force configure.');
    }

    let adminSettingsOk = false;
    let adminSettingsError = '';
    try {
      await syncNonSecretYouTubeAdminSettings({
        autoPublishYouTube: true,
        officialHandle: backendSaved?.officialHandle || targetHandle,
        oauthClientId: backendSaved?.oauthClientId || targetClientId,
      });
      adminSettingsOk = true;
    } catch (err) {
      adminSettingsError = extractErrorMessage(err, 'Failed to write YouTube metadata to Supabase app_settings.');
    }

    try {
      if (backendSaved) {
        const reloaded = await fetchAdminYouTubeConfig().catch(() => backendSaved);
        setYtAdminConfig(reloaded);
        setYtAutoPublish(Boolean(reloaded.autoPublishYouTube ?? reloaded.autoPublishEnabled ?? true));
        setYtOfficialHandleInput(reloaded.officialHandle || targetHandle);
        setYtOauthClientIdInput(reloaded.oauthClientId || targetClientId);
        setYtApiKeyInput('');
        setYtOauthSecretInput('');
        setYtRefreshTokenInput('');
      } else if (adminSettingsOk) {
        setYtAutoPublish(true);
        setYtOfficialHandleInput(targetHandle);
        setYtOauthClientIdInput(targetClientId);
      }

      if (!backendSaved && !adminSettingsOk) {
        const combined = backendError || adminSettingsError || 'Force configure failed for both server and Supabase.';
        setYtTestResult({ ok: false, message: combined });
        showError(combined, 'Force configure YouTube failed.');
        return;
      }

      const [testRes] = await Promise.all([
        testAdminYouTubeConnection().catch((err) => ({
          ok: false,
          message: extractErrorMessage(err, 'YouTube connection test unavailable.'),
        })),
        syncYouTubeApisRealtime().catch(() => {}),
      ]);

      if (!backendSaved && adminSettingsOk) {
        const msg = `Forced public YouTube config (${targetHandle} & OAuth Client ID) into Supabase app_settings, but server API returned: ${backendError}`;
        setYtTestResult({ ok: false, message: msg });
        showError(msg, 'YouTube backend force configure incomplete.');
        return;
      }

      if (backendSaved?.persistenceWarning) {
        if (testRes.ok) {
          setYtTestResult({
            ok: true,
            message: `${testRes.message} · Note: ${backendSaved.persistenceWarning}`,
          });
          showSuccess(`YouTube force configured & verified for ${targetHandle}: ${testRes.message}`);
        } else {
          const msg = `${backendSaved.persistenceWarning}${testRes.message ? ` (${testRes.message})` : ''}`;
          setYtTestResult({ ok: false, message: msg });
          showSuccess(`YouTube configuration saved to ${targetHandle} (${backendSaved.adminSettingsPersisted || adminSettingsOk ? 'Supabase app_settings saved' : 'memory updated'}). Check storage note below.`);
        }
        return;
      }

      setYtTestResult(testRes);
      showSuccess(
        testRes.ok
          ? `YouTube force configured & verified in real time for ${targetHandle}: ${testRes.message}`
          : `YouTube configuration forced & persisted in Supabase for ${targetHandle}. (${testRes.message})`
      );
    } finally {
      setYtConfigSaving(false);
    }
  };

  const handleTestYouTube = async () => {
    setYtTesting(true);
    setYtTestResult(null);
    try {
      const res = await testAdminYouTubeConnection();
      setYtTestResult(res);
      if (res.ok) {
        showSuccess(res.message);
      } else {
        showError(res.message, 'YouTube connection check reported incomplete credentials.');
      }
    } catch (err) {
      const msg = extractErrorMessage(err, 'YouTube connection test failed.');
      setYtTestResult({ ok: false, message: msg });
      showError(err, 'YouTube connection test failed.');
    } finally {
      setYtTesting(false);
    }
  };

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastMessage.trim()) return;
    setBroadcastSending(true);
    try {
      await adminBroadcastNotification(
        broadcastTitle.trim(),
        broadcastMessage.trim(),
        broadcastTargetUid || undefined
      );
      setBroadcastTitle('');
      setBroadcastMessage('');
      showSuccess(
        broadcastTargetUid
          ? 'Direct notification delivered to selected user.'
          : 'Platform-wide notification broadcast sent to members.'
      );
    } catch (err) {
      showError(err, 'Failed to send notification.');
    } finally {
      setBroadcastSending(false);
    }
  };

  const handleSaveLipilaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setLipilaSaving(true);
    try {
      const saved = (await saveAdminLipilaConfig({
        enabled: lipilaEnabled,
        apiUrl: lipilaApiUrl.trim(),
        webhookUrl: lipilaWebhookUrl.trim(),
        merchantChatId: lipilaMerchantChatId.trim(),
        merchantId: lipilaMerchantId.trim(),
        currency: lipilaCurrency.trim() || 'ZMW',
        verificationMode: lipilaVerificationMode,
        apiKey: lipilaApiKeyInput.trim() || undefined,
        apiSecret: lipilaApiSecretInput.trim() || undefined,
        webhookSecret: lipilaWebhookSecretInput.trim() || undefined,
      })) as LipilaAdminConfig;
      const reloaded = (await fetchAdminLipilaConfig().catch(() => saved)) as LipilaAdminConfig;
      setLipilaConfig(reloaded);
      setLipilaEnabled(Boolean(reloaded.enabled));
      await adminSaveSettings({ lipilaEnabled: Boolean(reloaded.enabled) }).catch(() => {});
      setLipilaApiKeyInput('');
      setLipilaApiSecretInput('');
      setLipilaWebhookSecretInput('');
      showSuccess('Lipila payment gateway settings encrypted and saved to persistent storage.');
    } catch (err) {
      showError(err, 'Failed to save Lipila settings.');
    } finally {
      setLipilaSaving(false);
    }
  };

  const handleTestLipila = async () => {
    setLipilaTesting(true);
    setLipilaTestResult(null);
    try {
      const result = await testAdminLipilaConnection();
      setLipilaTestResult(result);
      if (result.ok) {
        showSuccess(result.message);
      } else {
        showError(result.message, 'Lipila gateway test returned an issue.');
      }
    } catch (err) {
      showError(err, 'Lipila connection test failed.');
    } finally {
      setLipilaTesting(false);
    }
  };

  const openReportsCount = reports.filter((r) => r.status === 'open' || r.status === 'reviewing').length;

  const handleRetryJob = async (job: typeof youtubeUploadJobs[number]) => {
    setRetryingJobId(job.id);
    try {
      await adminRetryYouTubeJob(job);
      showSuccess(`Successfully retried and published "${job.title}" to Zedvevo Videos.`);
    } catch (err) {
      showError(err, 'Retry failed.');
    } finally {
      setRetryingJobId(null);
    }
  };

  const handleSavePodcastShow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!podTitle.trim() || !podHostName.trim()) return;
    setPodSubmitting(true);
    try {
      let coverUrl = editingPodcast?.coverUrl || '';
      let hostAvatarUrl = editingPodcast?.hostAvatarUrl || '';
      if (podCoverFile) {
        coverUrl = (await uploadDeviceFile(podCoverFile)).url;
      }
      if (podHostAvatarFile) {
        hostAvatarUrl = (await uploadDeviceFile(podHostAvatarFile)).url;
      }
      if (!coverUrl) {
        showError('Please select podcast cover artwork from your device.', 'Missing cover artwork.');
        return;
      }

      if (editingPodcast) {
        await adminUpdatePodcast(editingPodcast.id, {
          title: podTitle.trim(),
          hostName: podHostName.trim(),
          hostBio: podHostBio.trim(),
          category: podCategory,
          description: podDesc.trim(),
          coverUrl,
          hostAvatarUrl: hostAvatarUrl || undefined,
          scheduledAt: podScheduledAt || undefined,
          featured: podFeatured,
          exclusive: podExclusive,
          isPublished: podPublished,
        });
        showSuccess(`Updated podcast show "${podTitle.trim()}".`);
        setEditingPodcast(null);
      } else {
        await adminCreatePodcast({
          title: podTitle.trim(),
          hostName: podHostName.trim(),
          hostBio: podHostBio.trim(),
          hostAvatarUrl: hostAvatarUrl || undefined,
          category: podCategory,
          description: podDesc.trim(),
          coverUrl,
          scheduledAt: podScheduledAt || undefined,
          featured: podFeatured,
          exclusive: podExclusive,
          isPublished: podPublished,
        });
        showSuccess(`Published podcast show "${podTitle.trim()}".`);
      }

      setPodTitle('');
      setPodHostName('');
      setPodHostBio('');
      setPodDesc('');
      setPodScheduledAt('');
      setPodFeatured(false);
      setPodExclusive(false);
      setPodPublished(true);
      setPodCoverFile(null);
      setPodHostAvatarFile(null);
    } catch (err) {
      showError(err, 'Failed to save podcast show.');
    } finally {
      setPodSubmitting(false);
    }
  };

  const handleCreateEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetShowId = epPodcastId || allPodcastsAdmin[0]?.id;
    if (!targetShowId || !epTitle.trim() || !epAudioFile) {
      showError('Select a podcast show, episode title, and an MP3/audio file from your device.', 'Missing episode details.');
      return;
    }
    setEpSubmitting(true);
    try {
      const dur = await readMediaDuration(epAudioFile, 'audio');
      const uploadedAudio = await uploadDeviceFile(epAudioFile);
      let epCover: string | undefined;
      if (epCoverFile) {
        epCover = (await uploadDeviceFile(epCoverFile)).url;
      }
      await adminCreatePodcastEpisode({
        podcastId: targetShowId,
        title: epTitle.trim(),
        description: epDesc.trim(),
        audioUrl: uploadedAudio.url,
        coverUrl: epCover,
        duration: dur.formatted || '0:00',
        durationSec: dur.seconds || 0,
        episodeNumber: epNumber ? Number(epNumber) : undefined,
        featured: epFeatured,
        exclusive: epExclusive,
        isPublished: epPublished,
        scheduledAt: epScheduledAt || undefined,
      });
      const publishedTitle = epTitle.trim();
      setEpTitle('');
      setEpDesc('');
      setEpNumber('');
      setEpScheduledAt('');
      setEpAudioFile(null);
      setEpCoverFile(null);
      showSuccess(`Episode "${publishedTitle}" uploaded and published.`);
    } catch (err) {
      showError(err, 'Failed to create episode.');
    } finally {
      setEpSubmitting(false);
    }
  };

  const handlePublishTop5 = async () => {
    setSavingTop5(true);
    try {
      await adminSaveWeeklyTop5(top5Draft);
      showSuccess(`Published Top 5 Songs of the Week (${weeklyPeriodInfo.weekStart} – ${weeklyPeriodInfo.weekEnd}).`);
    } catch (err) {
      showError(err, 'Failed to publish Top 5 chart.');
    } finally {
      setSavingTop5(false);
    }
  };

  const resetAdForm = () => {
    setEditingAdId(null);
    setAdTitle('');
    setAdDescription('');
    setAdProvider('Direct');
    setAdPlacement('homepage_hero');
    setAdMediaType('image');
    setAdFormat('banner');
    setAdPublisherId(adminSettings.adsterraPublisherId || '');
    setAdZoneId('');
    setAdCode('');
    setAdPriority('10');
    setAdDeviceTargeting('all');
    setAdTargetUrl('');
    setAdTargetSections('');
    setAdStartDate('');
    setAdEndDate('');
    setAdFreqHours('0');
    setAdMaxSession('5');
    setAdCreativeFile(null);
    setShowAdPreview(false);
  };

  const startEditAd = (ad: AdvertisementItem) => {
    setEditingAdId(ad.id);
    setAdTitle(ad.title);
    setAdDescription(ad.description || '');
    setAdProvider(ad.provider);
    setAdPlacement(ad.placement);
    setAdMediaType(ad.mediaType);
    setAdFormat(ad.adFormat || 'banner');
    setAdPublisherId(ad.publisherId || adminSettings.adsterraPublisherId || '');
    setAdZoneId(ad.zoneId || '');
    setAdCode(ad.adCode || '');
    setAdPriority(String(ad.priority ?? 10));
    setAdDeviceTargeting(ad.deviceTargeting || 'all');
    setAdTargetUrl(ad.targetUrl || '');
    setAdTargetSections((ad.targetSections || []).join(', '));
    setAdStartDate(ad.startDate || '');
    setAdEndDate(ad.endDate || '');
    setAdFreqHours(String(ad.frequencyHours ?? 0));
    setAdMaxSession(String(ad.maxImpressionsPerSession ?? 5));
    setAdCreativeFile(null);
    setShowAdPreview(false);
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adTitle.trim()) return;
    const isCodeBased = adMediaType === 'html' || adMediaType === 'script';
    if (isCodeBased && !adCode.trim() && !(adProvider === 'Adsterra' && adZoneId.trim())) {
      showError('Please paste your HTML/Adsterra/Google AdSense script code (or enter an Adsterra Zone ID) before saving.', 'Missing ad code.');
      return;
    }
    setAdSubmitting(true);
    try {
      let imageUrl: string | undefined;
      let videoUrl: string | undefined;
      if (adCreativeFile && (adMediaType === 'image' || adMediaType === 'video')) {
        const uploaded = await uploadDeviceFile(adCreativeFile);
        if (adMediaType === 'video') {
          videoUrl = uploaded.url;
        } else {
          imageUrl = uploaded.url;
        }
      }

      const targetSectionsList = adTargetSections
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      if (editingAdId) {
        const existing = advertisements.find((a) => a.id === editingAdId);
        await adminUpdateAdvertisement(editingAdId, {
          title: adTitle.trim(),
          description: adDescription.trim() || undefined,
          provider: adProvider,
          mediaType: adMediaType,
          adFormat,
          publisherId: adPublisherId.trim(),
          zoneId: adZoneId.trim(),
          adCode: isCodeBased ? adCode.trim() : undefined,
          imageUrl: imageUrl ?? (adMediaType === 'image' ? existing?.imageUrl : undefined),
          videoUrl: videoUrl ?? (adMediaType === 'video' ? existing?.videoUrl : undefined),
          targetUrl: adTargetUrl.trim() || undefined,
          placement: adPlacement,
          targetSections: targetSectionsList,
          priority: parseFiniteNumber(adPriority, 0, 0, 1000),
          deviceTargeting: adDeviceTargeting,
          startDate: adStartDate || undefined,
          endDate: adEndDate || undefined,
          frequencyHours: parseFiniteNumber(adFreqHours, 0, 0),
          maxImpressionsPerSession: parseFiniteNumber(adMaxSession, 5, 0),
        });
        showSuccess('Advertisement campaign updated.');
      } else {
        await adminCreateAdvertisement({
          title: adTitle.trim(),
          description: adDescription.trim() || undefined,
          provider: adProvider,
          mediaType: adMediaType,
          adFormat,
          publisherId: adPublisherId.trim() || undefined,
          zoneId: adZoneId.trim() || undefined,
          adCode: isCodeBased ? adCode.trim() : undefined,
          imageUrl,
          videoUrl,
          targetUrl: adTargetUrl.trim() || undefined,
          placement: adPlacement,
          targetSections: targetSectionsList,
          priority: parseFiniteNumber(adPriority, 0, 0, 1000),
          deviceTargeting: adDeviceTargeting,
          startDate: adStartDate || undefined,
          endDate: adEndDate || undefined,
          frequencyHours: parseFiniteNumber(adFreqHours, 0, 0),
          maxImpressionsPerSession: parseFiniteNumber(adMaxSession, 5, 0),
        });
        showSuccess('Advertisement campaign launched.');
      }
      resetAdForm();
    } catch (err) {
      showError(err, 'Failed to save advertisement.');
    } finally {
      setAdSubmitting(false);
    }
  };

  const handleAssetUpload = async (
    file: File,
    field: 'logoUrl' | 'faviconUrl' | 'heroBannerUrl' | 'backgroundImageUrl',
    setter: (url: string) => void,
    label: string
  ) => {
    brandingDirtyAssetsRef.current.add(field);
    setUploadingBrandingAsset(field);
    try {
      const uploaded = await uploadDeviceFile(file);
      setter(uploaded.url);
      // Save this single asset immediately so uploading both Header Logo and Favicon never loses either one
      await adminSaveSettings({ [field]: uploaded.url });
      brandingDirtyAssetsRef.current.delete(field);
      showSuccess(`${label} uploaded and saved live.`);
    } catch (err) {
      showError(err, `Failed to upload ${label}.`);
    } finally {
      setUploadingBrandingAsset((prev) => (prev === field ? null : prev));
    }
  };

  const handleAssetClear = async (
    field: 'logoUrl' | 'faviconUrl' | 'heroBannerUrl' | 'backgroundImageUrl',
    setter: (url: string) => void,
    label: string
  ) => {
    brandingDirtyAssetsRef.current.add(field);
    setUploadingBrandingAsset(field);
    try {
      setter('');
      await adminSaveSettings({ [field]: '', _explicitClearFields: [field] });
      brandingDirtyAssetsRef.current.delete(field);
      showSuccess(`${label} cleared.`);
    } catch (err) {
      showError(err, `Failed to clear ${label}.`);
    } finally {
      setUploadingBrandingAsset((prev) => (prev === field ? null : prev));
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandingSaving(true);
    try {
      await adminSaveSettings({
        appName: appName.trim() || 'Zedvevo',
        appDescription: appDescription.trim(),
        announcementText: announcementText.trim(),
        primaryColor,
        secondaryColor,
        accentColor,
        ...(logoUrl.trim() ? { logoUrl: logoUrl.trim() } : {}),
        ...(faviconUrl.trim() ? { faviconUrl: faviconUrl.trim() } : {}),
        ...(heroBannerUrl.trim() ? { heroBannerUrl: heroBannerUrl.trim() } : {}),
        ...(backgroundImageUrl.trim() ? { backgroundImageUrl: backgroundImageUrl.trim() } : {}),
        navLabels,
        seoMetaTitle: seoMetaTitle.trim(),
        seoMetaDescription: seoMetaDescription.trim(),
        seoKeywords: seoKeywords.trim(),
        socialLinks: {
          website: socialWebsite.trim(),
          youtube: socialYoutube.trim(),
          instagram: socialInstagram.trim(),
          facebook: socialFacebook.trim(),
          tiktok: socialTiktok.trim(),
          whatsapp: whatsappNumber.trim(),
          helpEnabled: whatsappHelpEnabled,
          helpLabel: whatsappHelpLabel.trim() || 'WhatsApp Support',
          helpMessage:
            whatsappHelpMessage.trim() ||
            'Hello Zedvevo Support, I need assistance with the Zedvevo platform.',
        },
      });
      brandingDirtyAssetsRef.current.clear();
      showSuccess('Branding, theme colors, SEO metadata, WhatsApp support, and navigation labels saved.');
    } catch (err) {
      showError(err, 'Failed to save branding, SEO, and theme settings.');
    } finally {
      setBrandingSaving(false);
    }
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    const copy = [...sections];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setSections(copy);
  };

  const handleUploadJingleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setJingleBusy(true);
    try {
      const uploaded = await uploadDeviceFile(file);
      setJingleUrl(uploaded.url);
      setJingleName(file.name);
      await adminSaveJingleSettings({
        enabled: jingleEnabled,
        jingleUrl: uploaded.url,
        jingleName: file.name,
        position: jinglePosition,
        offsetSec: parseFiniteNumber(jingleOffsetSec, 0, 0, 30),
        volume: parseFiniteNumber(jingleVolume, 0.72, 0.05, 2),
      });
      showSuccess(`Official Zedvevo jingle "${file.name}" uploaded and activated.`);
    } catch (err) {
      showError(err, 'Failed to upload jingle file.');
    } finally {
      setJingleBusy(false);
    }
  };

  const handleGenerateStarterJingle = async () => {
    setJingleBusy(true);
    try {
      const res = await generateDefaultJingle();
      setJingleUrl(res.url);
      setJingleName('Zedvevo Official Synth Signature');
      await adminSaveJingleSettings({
        enabled: true,
        jingleUrl: res.url,
        jingleName: 'Zedvevo Official Synth Signature',
        position: jinglePosition,
        offsetSec: parseFiniteNumber(jingleOffsetSec, 0, 0, 30),
        volume: parseFiniteNumber(jingleVolume, 0.72, 0.05, 2),
      });
      showSuccess('Generated and activated the Official Zedvevo Audio Jingle!');
    } catch (err) {
      showError(err, 'Failed to generate default jingle.');
    } finally {
      setJingleBusy(false);
    }
  };

  const handleReprocessTrack = async (track: MusicTrack) => {
    setReprocessingId(track.id);
    try {
      const res = await adminReprocessTrackJingle(track, {
        enabled: jingleEnabled,
        jingleUrl,
        jingleName,
        position: jinglePosition,
        offsetSec: parseFiniteNumber(jingleOffsetSec, 0, 0, 30),
        volume: parseFiniteNumber(jingleVolume, 0.72, 0.05, 2),
      });
      showSuccess(`"${track.title}": ${res.message}`);
    } catch (err) {
      showError(err, 'Jingle reprocessing failed.');
    } finally {
      setReprocessingId(null);
    }
  };

  const handleCreateBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerFile || !bannerTitle.trim()) {
      showError('Please select a banner image from your device and enter a title.', 'Missing banner image or title.');
      return;
    }
    setBannerCreating(true);
    try {
      const uploaded = await uploadDeviceFile(bannerFile);
      await adminCreateHeroBanner({
        title: bannerTitle,
        subtitle: bannerSubtitle,
        badge: bannerBadge,
        imageUrl: uploaded.url,
        targetTab: bannerTarget,
      });
      setBannerTitle('');
      setBannerSubtitle('');
      setBannerFile(null);
      showSuccess('Hero banner published.');
    } catch (err) {
      showError(err, 'Failed to publish banner.');
    } finally {
      setBannerCreating(false);
    }
  };

  const navTabs = [
    { id: 'overview', label: 'Overview & Analytics', icon: Shield },
    { id: 'system_ops', label: 'System Operations', icon: Power },
    { id: 'video_player', label: 'Video Player Controls', icon: Tv },
    { id: 'awards', label: 'Local Awards', icon: Trophy },
    { id: 'users', label: 'Artists & Users', icon: Users },
    { id: 'youtube_central', label: 'Official YouTube', icon: Video },
    { id: 'reports', label: openReportsCount > 0 ? `Reports (${openReportsCount})` : 'Moderation & Reports', icon: Flag },
    { id: 'podcasts', label: 'Podcasts', icon: Podcast },
    { id: 'top5', label: 'Weekly Top 5', icon: TrendingUp },
    { id: 'ads', label: 'Ads & Analytics', icon: Megaphone },
    { id: 'branding', label: 'Branding & Theme', icon: Palette },
    { id: 'homepage', label: 'Homepage & Banners', icon: Layout },
    { id: 'jingle', label: 'Jingle & Audio Mixer', icon: Volume2 },
    { id: 'downloads', label: 'Downloads & FFmpeg', icon: Download },
    { id: 'meta_facebook', label: 'Meta Facebook', icon: Share2 },
    { id: 'facebook_pages', label: 'Facebook Pages', icon: Globe },
    { id: 'sharing', label: 'WhatsApp & Previews', icon: Globe },
    { id: 'content', label: 'Music, Videos & Feed', icon: Music },
    { id: 'finance', label: 'Payments & Lipila', icon: DollarSign },
    { id: 'albums', label: 'Albums & EPs', icon: Disc3 },
    { id: 'routenote', label: 'Music Distribution', icon: Globe },
    { id: 'seo_center', label: 'SEO CENTER', icon: Globe },
    { id: 'appcreator24', label: 'AppCreator24 & Phone', icon: Smartphone },
    { id: 'supabase', label: 'Supabase Sync', icon: Database },
    { id: 'logs', label: 'Audit Logs', icon: History },
  ] as const;

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="zed-discover-gradient rounded-3xl p-6 md:p-8 text-white shadow-xl border border-[#A855F7]/30">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-bold text-[#FACC15] flex items-center gap-1.5">
                <Shield className="w-4 h-4" /> Zedvevo Master Control Panel
              </p>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#190830]/75 border border-[#FACC15]/40 text-[10px] font-bold text-[#FDE047]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live Real-Time Sync{adminRealtimeTick ? ` · ${adminRealtimeTick}` : ''}
              </span>
            </div>
            <h2 className="font-display text-2xl md:text-3xl font-extrabold mt-1">
              Platform Administration, Central Video Publishing, Podcasts & Advertising
            </h2>
          </div>
          <button
            type="button"
            disabled={syncingAdminDb}
            onClick={async () => {
              setSyncingAdminDb(true);
              try {
                await refreshAdminDashboardData();
                showSuccess('Synced live users, catalog, payments, and activity logs from production database.');
              } catch (err) {
                showError(err, 'Unable to refresh live database records.');
              } finally {
                setSyncingAdminDb(false);
              }
            }}
            className="px-4 py-2 rounded-full zed-btn-gold text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingAdminDb ? 'animate-spin' : ''}`} />
            {syncingAdminDb ? 'Syncing DB...' : 'Sync Live DB'}
          </button>
        </div>
        {statusMessage && (
          <div className="mt-3 bg-emerald-500/20 border border-emerald-400/40 rounded-2xl px-4 py-2.5 text-xs text-emerald-100 font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              {statusMessage}
            </span>
            <button type="button" onClick={() => setStatusMessage('')} className="text-emerald-200 hover:text-white font-bold shrink-0">
              Dismiss
            </button>
          </div>
        )}
        {statusError && (
          <div className="mt-3 bg-rose-500/20 border border-rose-400/50 rounded-2xl px-4 py-2.5 text-xs text-rose-100 font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
              {statusError}
            </span>
            <button type="button" onClick={() => setStatusError('')} className="text-rose-200 hover:text-white font-bold shrink-0">
              Dismiss
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {navTabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-4 py-2.5 rounded-full text-xs whitespace-nowrap flex items-center gap-1.5 transition-all ${
                tab === item.id
                  ? 'zed-btn-gold font-extrabold shadow-sm'
                  : 'zed-btn-icon-surface font-bold text-zinc-200 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (() => {
        const mergedMostViewedVideos = [
          ...videos.map((v) => ({
            id: v.id,
            title: v.title,
            creator: v.artistName,
            views: v.views || 0,
            likes: v.likes || 0,
            source: v.sourceType === 'youtube' ? 'Zedvevo · YT' : 'Zedvevo Video',
          })),
          ...officialZedvevoVideos
            .filter((yt) => !videos.some((v) => v.youtubeId === yt.youtubeId))
            .map((yt) => ({
              id: `yt_${yt.youtubeId}`,
              title: yt.title,
              creator: yt.channelTitle || 'Zedvevo Videos',
              views: yt.viewCount || 0,
              likes: yt.likeCount || 0,
              source: 'Official @ZedvevoVideos',
            })),
          ...youtubeDiscoverVideos
            .filter((yt) => !videos.some((v) => v.youtubeId === yt.youtubeId) && !officialZedvevoVideos.some((o) => o.youtubeId === yt.youtubeId))
            .map((yt) => ({
              id: `yt_${yt.youtubeId}`,
              title: yt.title,
              creator: yt.channelTitle || 'YouTube',
              views: yt.viewCount || 0,
              likes: yt.likeCount || 0,
              source: 'YouTube Discovery',
            })),
        ].sort((a, b) => b.views - a.views);

        const mostPlayedTracks = [...masterTracks].sort((a, b) => (b.plays || 0) - (a.plays || 0));
        const totalSongPlays = masterTracks.reduce((acc, t) => acc + (t.plays || 0), 0);
        const totalZedvevoVideoViews =
          videos.reduce((acc, v) => acc + (v.views || 0), 0) +
          officialZedvevoVideos
            .filter((yt) => !videos.some((v) => v.youtubeId === yt.youtubeId))
            .reduce((acc, yt) => acc + (yt.viewCount || 0), 0);
        const uniqueVisitorsCount = siteMetrics.uniqueVisitors ?? siteMetrics.registeredVisitors ?? 0;
        const connectedPhonesCount = siteMetrics.appCreatorConnectedDevices ?? 0;
        const topArtistsByImpact = profiles
          .filter((p) => p.role === 'artist' || p.role === 'creator' || p.role === 'label')
          .map((p) => {
            const artistSongs = masterTracks.filter((t) => t.artistId === p.uid);
            const artistVideos = videos.filter((v) => v.artistId === p.uid);
            const playsSum = artistSongs.reduce((s, t) => s + (t.plays || 0), 0);
            const viewsSum = artistVideos.reduce((s, v) => s + (v.views || 0), 0);
            return {
              profile: p,
              songsCount: artistSongs.length,
              videosCount: artistVideos.length,
              totalEngagement: playsSum + viewsSum + (p.followersCount || 0),
              playsSum,
              viewsSum,
            };
          })
          .sort((a, b) => b.totalEngagement - a.totalEngagement);

        return (
        <div className="space-y-6">
          {/* Real-Time Site Views & Permanent Cumulative Analytics */}
          <div className="ios-card border border-[#C8F900]/25 rounded-3xl p-5 md:p-6 text-white shadow-lg space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8F900] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#C8F900] animate-pulse" /> Permanent Site Views
                </p>
                <h3 className="font-display text-2xl md:text-3xl font-extrabold tabular-nums text-white">
                  {siteMetrics.totalViews.toLocaleString()} Total Lifetime Views
                </h3>
                <p className="text-xs text-zinc-400">
                  Cumulative database-backed traffic across all browsers and phones
                  {topPagesTotal > 0 ? ` · ${topPagesTotal.toLocaleString()} tracked page views` : ''}.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={refreshingSiteViews}
                  onClick={async () => {
                    setRefreshingSiteViews(true);
                    try {
                      await refreshSiteMetrics(true);
                      showSuccess('Refreshed live permanent site views from database.');
                    } catch (err) {
                      showError(err, 'Could not refresh site views.');
                    } finally {
                      setRefreshingSiteViews(false);
                    }
                  }}
                  className="bg-white/10 hover:bg-white/15 border border-white/15 rounded-full px-4 py-2.5 text-xs font-bold text-white inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${refreshingSiteViews ? 'animate-spin' : ''}`} />
                  {refreshingSiteViews ? 'Refreshing...' : 'Refresh Views'}
                </button>
                <div className="bg-[#0B0B12] border border-white/10 rounded-2xl px-4 py-3 min-w-[140px]">
                  <p className="text-[10px] font-bold uppercase text-zinc-400">Live Active Now</p>
                  <p className="text-2xl font-extrabold text-[#C8F900] tabular-nums mt-0.5">
                    {(siteMetrics.activeVisitors ?? 0).toLocaleString()}
                  </p>
                  {connectedPhonesCount > 0 && (
                    <p className="text-[10px] text-zinc-300 font-semibold mt-0.5">
                      {connectedPhonesCount.toLocaleString()} APK {connectedPhonesCount === 1 ? 'phone' : 'phones'}
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
              <div className="bg-[#151520] border border-white/10 rounded-2xl px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase text-zinc-400">Today</p>
                <p className="text-lg font-extrabold tabular-nums text-white mt-0.5">{siteMetrics.dailyViews.toLocaleString()}</p>
              </div>
              <div className="bg-[#151520] border border-white/10 rounded-2xl px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase text-zinc-400">Yesterday</p>
                <p className="text-lg font-extrabold tabular-nums text-white mt-0.5">{(siteMetrics.yesterdayViews || 0).toLocaleString()}</p>
              </div>
              <div className="bg-[#151520] border border-white/10 rounded-2xl px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase text-zinc-400">This Week</p>
                <p className="text-lg font-extrabold tabular-nums text-white mt-0.5">{(siteMetrics.weeklyViews ?? 0).toLocaleString()}</p>
              </div>
              <div className="bg-[#151520] border border-white/10 rounded-2xl px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase text-zinc-400">This Month</p>
                <p className="text-lg font-extrabold tabular-nums text-white mt-0.5">{(siteMetrics.monthlyViews ?? 0).toLocaleString()}</p>
              </div>
              <div className="bg-[#151520] border border-white/10 rounded-2xl px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase text-zinc-400">Unique Visitors</p>
                <p className="text-lg font-extrabold tabular-nums text-white mt-0.5">
                  {uniqueVisitorsCount.toLocaleString()}
                </p>
              </div>
              <div className="bg-[#151520] border border-white/10 rounded-2xl px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase text-zinc-400">Total Plays</p>
                <p className="text-lg font-extrabold tabular-nums text-[#C8F900] mt-0.5">{totalSongPlays.toLocaleString()}</p>
              </div>
              <div className="bg-[#151520] border border-white/10 rounded-2xl px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase text-zinc-400">Video Views</p>
                <p className="text-lg font-extrabold tabular-nums text-[#F0ABFC] mt-0.5">{totalZedvevoVideoViews.toLocaleString()}</p>
              </div>
            </div>
          </div>

          {/* Real-Time Song & Video Upload Pricing Bar */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setOverviewPricingSaving(true);
              try {
                await adminSaveSettings({
                  songPublishFeeZmw: parseFiniteNumber(songFee, 12, 0),
                  videoPublishFeeZmw: parseFiniteNumber(videoFee, 12, 0),
                  albumPublishFeeZmw: parseFiniteNumber(albumFee, 75, 0),
                  distributionFeeZmw: parseFiniteNumber(distributionFee, 150, 0),
                  requireUploadFee: sysRequireUploadFee,
                });
                showSuccess('Live upload charges updated across all Zedvevo pages.');
              } catch (err) {
                showError(err, 'Failed to update live upload charges.');
              } finally {
                setOverviewPricingSaving(false);
              }
            }}
            className="ios-card p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4 border border-[#C8F900]/25"
          >
            <div className="space-y-1">
              <h3 className="font-display font-extrabold text-sm text-white flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-[#C8F900]" /> Real-Time Upload Pricing
              </h3>
              <p className="text-xs text-zinc-400">
                Change Song, Video, Album Upload, and Music Distribution fees live (set 0 for Free). Updates push instantly to every user page.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Song Upload (ZMW)</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={songFee}
                  onChange={(e) => setSongFee(e.target.value)}
                  className="w-28 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-extrabold text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Video Upload (ZMW)</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={videoFee}
                  onChange={(e) => setVideoFee(e.target.value)}
                  className="w-28 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-extrabold text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Album Upload (ZMW)</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={albumFee}
                  onChange={(e) => setAlbumFee(e.target.value)}
                  className="w-28 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-extrabold text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Distribution (ZMW)</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={distributionFee}
                  onChange={(e) => setDistributionFee(e.target.value)}
                  className="w-28 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-extrabold text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-zinc-200 pb-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sysRequireUploadFee}
                  onChange={(e) => setSysRequireUploadFee(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Require Fee
              </label>
              <button
                type="submit"
                disabled={overviewPricingSaving}
                className="zed-btn-gold disabled:opacity-60 font-extrabold px-5 py-2.5 rounded-full text-xs whitespace-nowrap transition-colors"
              >
                {overviewPricingSaving ? 'Updating...' : 'Apply Live Prices'}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Registered Profiles</span>
              <h3 className="text-3xl font-extrabold text-white mt-1 tabular-nums">{profiles.length}</h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Songs (Branded / Pending)</span>
              <h3 className="text-3xl font-extrabold text-[#C8F900] mt-1 tabular-nums">
                {masterTracks.length}{' '}
                <span className="text-xs font-bold text-zinc-400">
                  ({brandedCount}/{pendingJingleCount})
                </span>
              </h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Podcasts &amp; Episodes</span>
              <h3 className="text-3xl font-extrabold text-white mt-1 tabular-nums">
                {allPodcastsAdmin.length} · {allEpisodesAdmin.length}
              </h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Videos &amp; Feed Posts</span>
              <h3 className="text-3xl font-extrabold text-[#F0ABFC] mt-1 tabular-nums">
                {videos.length} · {feedPosts.length}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setTab('reports')}
              className="ios-card p-5 text-left hover:border-[#C8F900]/50 transition-colors"
            >
              <span className="text-xs text-zinc-400 font-semibold">Open Reports</span>
              <h3 className={`text-3xl font-extrabold mt-1 tabular-nums ${openReportsCount > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                {openReportsCount}
              </h3>
            </button>
          </div>

          {/* Live Adsterra Revenue & Monthly Earnings */}
          <AdminAdsterraRevenueCard onOpenAdsTab={() => setTab('ads')} />

          {/* Most Viewed Videos & Most Played Songs */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="ios-card p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-sm text-white flex items-center gap-2">
                  <Eye className="w-4 h-4 text-[#C8F900]" /> Most Viewed Videos
                </h3>
                <span className="text-[11px] font-bold text-zinc-400">Live Rank</span>
              </div>
              {mergedMostViewedVideos.length === 0 ? (
                <p className="text-xs text-zinc-400">No videos recorded yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {mergedMostViewedVideos.slice(0, 6).map((item, idx) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          <span className="text-[#C8F900] mr-1.5">#{idx + 1}</span>
                          {item.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {item.creator} · {item.source}
                        </p>
                      </div>
                      <span className="font-extrabold text-zinc-200 tabular-nums shrink-0">
                        {item.views.toLocaleString()} views
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ios-card p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-sm text-white flex items-center gap-2">
                  <Music className="w-4 h-4 text-[#C8F900]" /> Most Played Songs
                </h3>
                <span className="text-[11px] font-bold text-zinc-400">Live Streams</span>
              </div>
              {mostPlayedTracks.length === 0 ? (
                <p className="text-xs text-zinc-400">No songs published yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {mostPlayedTracks.slice(0, 6).map((t, idx) => (
                    <div key={t.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          <span className="text-[#C8F900] mr-1.5">#{idx + 1}</span>
                          {t.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {t.artistName} · {(t.likes || 0).toLocaleString()} likes
                        </p>
                      </div>
                      <span className="font-extrabold text-zinc-200 tabular-nums shrink-0">
                        {(t.plays || 0).toLocaleString()} plays
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ios-card p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-sm text-white flex items-center gap-2">
                  <Crown className="w-4 h-4 text-[#C8F900]" /> Top Artists &amp; Creators
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setUserRoleFilter('artist');
                    setTab('users');
                  }}
                  className="text-[11px] font-bold text-[#C8F900] hover:underline"
                >
                  Manage All
                </button>
              </div>
              {topArtistsByImpact.length === 0 ? (
                <p className="text-xs text-zinc-400">No artists or creators registered yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {topArtistsByImpact.slice(0, 6).map((row, idx) => (
                    <div key={row.profile.uid} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate flex items-center gap-1">
                          <span className="text-[#C8F900] mr-1">#{idx + 1}</span>
                          {row.profile.displayName}
                          {row.profile.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate capitalize">
                          {row.profile.role} · {row.songsCount} songs · {row.videosCount} videos
                        </p>
                      </div>
                      <span className="font-extrabold text-zinc-200 tabular-nums shrink-0">
                        {(row.profile.followersCount || 0).toLocaleString()} fans
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="ios-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-extrabold text-sm text-white flex items-center gap-2">
                  <Eye className="w-4 h-4 text-[#C8F900]" /> Most Visited Pages
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Live tracked route views across Zedvevo ({topPagesTotal.toLocaleString()} total page views).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadTopVisitedPages(false)}
                  disabled={refreshingTopPages}
                  className="px-3.5 py-1.5 rounded-full text-[11px] font-bold border border-white/15 bg-white/10 text-white hover:bg-white/15 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${refreshingTopPages ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>
            {topPages.length === 0 ? (
              <p className="text-xs text-zinc-400">Page visits will appear here automatically as visitors browse Zedvevo.</p>
            ) : (
              <div className="space-y-2.5">
                {topPages.map((pg, idx) => {
                  const maxCount = Math.max(1, topPages[0]?.count || 1);
                  const pct = Math.max(4, Math.round((pg.count / maxCount) * 100));
                  return (
                    <div key={pg.path} className="space-y-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="font-extrabold text-[#C8F900] tabular-nums w-5 shrink-0">#{idx + 1}</span>
                          <span className="font-bold text-white truncate">{pg.label}</span>
                          <span className="text-[11px] font-mono text-zinc-400 truncate hidden sm:inline">{pg.path}</span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-[10px] text-zinc-500 hidden md:inline">
                            {new Date(pg.lastVisitedAt).toLocaleString()}
                          </span>
                          <span className="font-extrabold text-zinc-200 tabular-nums">
                            {pg.count.toLocaleString()} views
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#C8F900] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Server Media Storage Monitor */}
            <div className="ios-card p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-[#C8F900]" /> Server Media Storage Monitor
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Live usage breakdown for audio, video, and artwork stored on the Zedvevo media volume.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={storageLoading}
                  onClick={() => void loadStorageStats()}
                  className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${storageLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              {storageStats ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-[#151520] border border-white/10 rounded-2xl p-3.5">
                      <p className="text-[11px] font-bold text-zinc-400">Total Media Size</p>
                      <p className="text-xl font-extrabold text-white tabular-nums mt-0.5">
                        {formatBytes(storageStats.totalBytes)}
                      </p>
                    </div>
                    <div className="bg-[#151520] border border-white/10 rounded-2xl p-3.5">
                      <p className="text-[11px] font-bold text-zinc-400">Stored Files</p>
                      <p className="text-xl font-extrabold text-[#C8F900] tabular-nums mt-0.5">
                        {storageStats.totalFiles.toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="bg-[#0B0B12] border border-white/10 rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-zinc-400">Audio</p>
                      <p className="font-bold text-white tabular-nums">{storageStats.audioCount} files</p>
                      <p className="text-[11px] text-[#C8F900] font-semibold tabular-nums">{formatBytes(storageStats.audioBytes)}</p>
                    </div>
                    <div className="bg-[#0B0B12] border border-white/10 rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-zinc-400">Video</p>
                      <p className="font-bold text-white tabular-nums">{storageStats.videoCount} files</p>
                      <p className="text-[11px] text-[#C8F900] font-semibold tabular-nums">{formatBytes(storageStats.videoBytes)}</p>
                    </div>
                    <div className="bg-[#0B0B12] border border-white/10 rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-zinc-400">Images</p>
                      <p className="font-bold text-white tabular-nums">{storageStats.imageCount} files</p>
                      <p className="text-[11px] text-[#C8F900] font-semibold tabular-nums">{formatBytes(storageStats.imageBytes)}</p>
                    </div>
                    <div className="bg-[#0B0B12] border border-white/10 rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-zinc-400">Other</p>
                      <p className="font-bold text-white tabular-nums">{storageStats.otherCount} files</p>
                      <p className="text-[11px] text-[#C8F900] font-semibold tabular-nums">{formatBytes(storageStats.otherBytes)}</p>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">
                  {storageLoading ? 'Scanning media storage volume...' : 'Click Refresh to load storage statistics.'}
                </p>
              )}
            </div>

            {/* Broadcast Platform Notification */}
            <form onSubmit={handleSendBroadcast} className="ios-card p-6 space-y-3">
              <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                <Send className="w-4 h-4 text-[#C8F900]" /> Send Platform Notification
              </h3>
              <p className="text-xs text-zinc-400">
                Deliver real-time notifications to all registered Zedvevo accounts or target a specific member.
              </p>
              <select
                value={broadcastTargetUid}
                onChange={(e) => setBroadcastTargetUid(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
              >
                <option value="" className="bg-[#151520] text-white">Broadcast to All Members ({profiles.length} accounts)</option>
                {profiles.slice(0, 100).map((p) => (
                  <option key={p.uid} value={p.uid} className="bg-[#151520] text-white">
                    {p.displayName} ({p.role})
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="Notification headline..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <textarea
                required
                rows={3}
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                placeholder="Write announcement or creator update..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 resize-none focus:outline-none focus:border-[#C8F900]"
              />
              <button
                type="submit"
                disabled={broadcastSending}
                className="w-full zed-btn-gold disabled:opacity-60 font-extrabold py-2.5 rounded-full text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {broadcastSending ? 'Sending...' : broadcastTargetUid ? 'Send Direct Notification' : 'Broadcast Notification'}
              </button>
            </form>
          </div>
        </div>
        );
      })()}

      {/* SYSTEM OPERATIONS CONTROL CENTER */}
      {tab === 'system_ops' && (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSysOpsSaving(true);
              try {
                await adminSaveSettings({
                  maintenanceMode: sysMaintenanceMode,
                  maintenanceMessage: sysMaintenanceMessage.trim(),
                  allowRegistrations: sysAllowRegistrations,
                  allowSongUploads: sysAllowSongUploads,
                  allowVideoUploads: sysAllowVideoUploads,
                  allowFeedPosts: sysAllowFeedPosts,
                  allowComments: sysAllowComments,
                  requireUploadFee: sysRequireUploadFee,
                  defaultDownloadsEnabled: sysDefaultDownloadsEnabled,
                  enableYouTubeDiscovery: sysEnableYouTubeDiscovery,
                  showSiteViewsCounter: sysShowSiteViewsCounter,
                  showHeroBanner: sysShowHeroBanner,
                  showMostViewedHome: sysShowMostViewedHome,
                  announcementText: announcementText.trim(),
                  songPublishFeeZmw: parseFiniteNumber(songFee, 12, 0),
                  videoPublishFeeZmw: parseFiniteNumber(videoFee, 12, 0),
                  albumPublishFeeZmw: parseFiniteNumber(albumFee, 75, 0),
                  distributionFeeZmw: parseFiniteNumber(distributionFee, 150, 0),
                  annualPlanFeeZmw: parseFiniteNumber(annualFee, 250, 0),
                  platformCommissionPct: parseFiniteNumber(commission, 20, 0, 100),
                });
                showSuccess('System operations configuration saved and applied live across Zedvevo.');
              } catch (err) {
                showError(err, 'Failed to save system operations.');
              } finally {
                setSysOpsSaving(false);
              }
            }}
            className="ios-card p-6 md:p-8 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <h3 className="font-display font-extrabold text-lg text-white flex items-center gap-2">
                  <Power className="w-5 h-5 text-[#C8F900]" /> Master System Operations Control
                </h3>
                <p className="text-xs text-zinc-400">
                  Control every public platform feature in real time — registrations, uploads, fees, downloads, feed, comments, YouTube discovery, site views counter, homepage views below hero banner, and maintenance mode.
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-extrabold border ${
                  sysMaintenanceMode
                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                    : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                }`}
              >
                {sysMaintenanceMode ? 'Maintenance Mode ACTIVE' : 'All Systems Live'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  label: 'Maintenance Mode (Admin Bypass)',
                  desc: 'Temporarily lock public access while keeping admin access active.',
                  value: sysMaintenanceMode,
                  setter: setSysMaintenanceMode,
                  danger: true,
                },
                {
                  label: 'Allow New Registrations',
                  desc: 'Allow new listeners, artists, creators, and labels to create accounts.',
                  value: sysAllowRegistrations,
                  setter: setSysAllowRegistrations,
                },
                {
                  label: 'Allow Song Uploads',
                  desc: 'Enable artists to publish new songs with FFmpeg jingle mastering.',
                  value: sysAllowSongUploads,
                  setter: setSysAllowSongUploads,
                },
                {
                  label: 'Allow Video Uploads',
                  desc: 'Enable artists and creators to publish music videos & device videos.',
                  value: sysAllowVideoUploads,
                  setter: setSysAllowVideoUploads,
                },
                {
                  label: 'Require Upload Fee (Song & Video)',
                  desc: 'Require mobile money upload payment on non-admin song and video releases using your live fees.',
                  value: sysRequireUploadFee,
                  setter: setSysRequireUploadFee,
                },
                {
                  label: 'Default Track Downloads Enabled',
                  desc: 'Allow listeners to download official Zedvevo-branded MP3 releases globally.',
                  value: sysDefaultDownloadsEnabled,
                  setter: setSysDefaultDownloadsEnabled,
                },
                {
                  label: 'Allow Community Feed Posts',
                  desc: 'Enable users to publish photos, videos, and music posts in Feed.',
                  value: sysAllowFeedPosts,
                  setter: setSysAllowFeedPosts,
                },
                {
                  label: 'Allow Comments & Replies',
                  desc: 'Enable user comments and replies on videos and community feed posts.',
                  value: sysAllowComments,
                  setter: setSysAllowComments,
                },
                {
                  label: 'YouTube Discovery & Search',
                  desc: 'Show YouTube music discovery results and search across Home & Videos.',
                  value: sysEnableYouTubeDiscovery,
                  setter: setSysEnableYouTubeDiscovery,
                },
                {
                  label: 'Homepage Hero Slide Banner',
                  desc: 'Show or hide the top sliding hero banner carousel on the homepage.',
                  value: sysShowHeroBanner,
                  setter: setSysShowHeroBanner,
                },
                {
                  label: 'Public Real-Time Site Views Bar',
                  desc: 'Display live site views and active visitors bar directly below the hero banner.',
                  value: sysShowSiteViewsCounter,
                  setter: setSysShowSiteViewsCounter,
                },
                {
                  label: 'Most Viewed & Most Played (Below Hero)',
                  desc: 'Toggle ON or OFF the Most Viewed & Most Played home section below the hero slide banner.',
                  value: sysShowMostViewedHome,
                  setter: setSysShowMostViewedHome,
                },
              ].map((toggle) => (
                <div
                  key={toggle.label}
                  className={`p-4 rounded-2xl border flex items-center justify-between gap-4 ${
                    toggle.danger && toggle.value
                      ? 'bg-amber-500/15 border-amber-400/35'
                      : 'bg-[#151520] border-white/10'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-white">{toggle.label}</p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{toggle.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggle.setter(!toggle.value)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold shrink-0 transition-colors ${
                      toggle.value
                        ? toggle.danger
                          ? 'bg-amber-500 text-[#05050A]'
                          : 'zed-btn-gold'
                        : 'bg-white/10 border border-white/15 text-zinc-400'
                    }`}
                  >
                    {toggle.value ? 'ENABLED' : 'PAUSED'}
                  </button>
                </div>
              ))}
            </div>

            {sysMaintenanceMode && (
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Maintenance Notice Message</label>
                <input
                  type="text"
                  maxLength={280}
                  value={sysMaintenanceMessage}
                  onChange={(e) => setSysMaintenanceMessage(e.target.value)}
                  placeholder="Zedvevo is undergoing scheduled system upgrades. We will be back online shortly."
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-white/10">
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Upload Fee (ZMW)</label>
                <input
                  type="number"
                  min={0}
                  value={songFee}
                  onChange={(e) => setSongFee(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Annual Pro Fee (ZMW)</label>
                <input
                  type="number"
                  min={0}
                  value={annualFee}
                  onChange={(e) => setAnnualFee(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Platform Commission (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={commission}
                  onChange={(e) => setCommission(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Top Announcement Banner</label>
                <input
                  type="text"
                  maxLength={280}
                  value={announcementText}
                  onChange={(e) => setAnnouncementText(e.target.value)}
                  placeholder="Optional global banner..."
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#C8F900]" />
                Changes propagate immediately to all active visitors and listeners.
              </p>
              <button
                type="submit"
                disabled={sysOpsSaving}
                className="zed-btn-gold disabled:opacity-60 font-extrabold px-6 py-3 rounded-full text-xs"
              >
                {sysOpsSaving ? 'Applying System Controls...' : 'Save & Apply System Operations'}
              </button>
            </div>
          </form>

          {/* EMAIL DELIVERY & CUSTOM SMTP SETTINGS (PASSWORD RESET FIX) */}
          <form onSubmit={handleSaveSmtpConfig} className="ios-card p-6 md:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <h3 className="font-display font-extrabold text-lg text-white flex items-center gap-2">
                  <Mail className="w-5 h-5 text-[#FACC15]" /> Email Delivery &amp; Custom SMTP Settings (Password Reset)
                </h3>
                <p className="text-xs text-zinc-400">
                  Fixes empty <code className="text-zinc-200">{'{}'}</code> or gateway timeout errors when users reset passwords by connecting Zedvevo directly to your SMTP server.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-extrabold border ${
                    smtpStatus?.configured && smtpStatus?.lastTestOk
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      : smtpStatus?.configured
                      ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                  }`}
                >
                  {smtpStatus?.configured && smtpStatus?.lastTestOk
                    ? 'SMTP Verified & Ready'
                    : smtpStatus?.configured
                    ? 'SMTP Saved — Needs Verification'
                    : 'SMTP Setup Remaining'}
                </span>
                <button
                  type="button"
                  disabled={smtpLoading}
                  onClick={() => void loadSmtpStatus(false)}
                  className="px-3 py-1.5 rounded-full zed-btn-icon-surface text-xs font-bold inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${smtpLoading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>
            </div>

            {smtpStatus?.remainingChecklist && (
              <div className="rounded-2xl bg-[#151520] border border-white/10 p-4 space-y-2.5">
                <p className="text-xs font-extrabold text-white">SMTP Completion Checklist (What&apos;s Remaining)</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {smtpStatus.remainingChecklist.map((step) => (
                    <div
                      key={step.id}
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                        step.done
                          ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
                          : 'bg-amber-500/10 border-amber-400/30 text-amber-100'
                      }`}
                    >
                      {step.done ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold">{step.label}</p>
                        <p className="text-[11px] opacity-85 mt-0.5 break-words">{step.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">SMTP Host</label>
                <input
                  type="text"
                  value={smtpHost}
                  onChange={(e) => {
                    setSmtpDirty(true);
                    setSmtpHost(e.target.value);
                  }}
                  placeholder="smtp.gmail.com / smtp.resend.com / smtp.zoho.com"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#A855F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">SMTP Port</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={smtpPort}
                  onChange={(e) => {
                    setSmtpDirty(true);
                    const p = Number(e.target.value);
                    setSmtpPort(e.target.value);
                    if (p === 465) setSmtpSecure(true);
                    else if (p === 587 || p === 2525) setSmtpSecure(false);
                  }}
                  placeholder="587 (STARTTLS) or 465 (SSL)"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#A855F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Encryption Mode</label>
                <select
                  value={smtpSecure ? 'ssl' : 'starttls'}
                  onChange={(e) => {
                    setSmtpDirty(true);
                    const isSsl = e.target.value === 'ssl';
                    setSmtpSecure(isSsl);
                    if (isSsl && smtpPort === '587') setSmtpPort('465');
                    if (!isSsl && smtpPort === '465') setSmtpPort('587');
                  }}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#A855F7]"
                >
                  <option value="starttls" className="bg-[#151520] text-white">STARTTLS (Port 587 / 2525 — Recommended)</option>
                  <option value="ssl" className="bg-[#151520] text-white">SSL / Implicit TLS (Port 465)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">SMTP Username</label>
                <input
                  type="text"
                  value={smtpUser}
                  onChange={(e) => {
                    setSmtpDirty(true);
                    setSmtpUser(e.target.value);
                  }}
                  placeholder="your-account@gmail.com or resend"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#A855F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">
                  SMTP Password / App Password {smtpStatus?.hasPassword ? '(Saved — leave blank to keep)' : ''}
                </label>
                <input
                  type="password"
                  value={smtpPass}
                  onChange={(e) => {
                    setSmtpDirty(true);
                    setSmtpPass(e.target.value);
                  }}
                  placeholder={smtpStatus?.hasPassword ? '•••••••••••• (leave blank to keep)' : 'Enter SMTP password or App Password'}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#A855F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Sender &quot;From&quot; Email</label>
                <input
                  type="email"
                  value={smtpFromEmail}
                  onChange={(e) => {
                    setSmtpDirty(true);
                    setSmtpFromEmail(e.target.value);
                  }}
                  placeholder="noreply@zedvevo.xyz"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#A855F7]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Sender Display Name</label>
                <input
                  type="text"
                  value={smtpFromName}
                  onChange={(e) => {
                    setSmtpDirty(true);
                    setSmtpFromName(e.target.value);
                  }}
                  placeholder="Zedvevo"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#A855F7]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Test Email Recipient (optional)</label>
                <input
                  type="email"
                  value={smtpTestRecipient}
                  onChange={(e) => setSmtpTestRecipient(e.target.value)}
                  placeholder="admin@zedvevo.xyz (receives a live verification email)"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#A855F7]"
                />
              </div>
            </div>

            {smtpResult && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold ${
                  smtpResult.ok
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                }`}
              >
                {smtpResult.message}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-zinc-400">
                Credentials are encrypted on the server (AES-256-GCM) and never exposed to browsers. Remember to also configure Supabase Dashboard Custom SMTP or set <code className="text-zinc-200">SUPABASE_SECRET_KEY</code> on the server.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={smtpTesting}
                  onClick={() => void handleTestSmtpDelivery()}
                  className="zed-btn-icon disabled:opacity-60 font-extrabold px-5 py-2.5 rounded-full text-xs"
                >
                  {smtpTesting ? 'Testing SMTP...' : smtpTestRecipient.trim() ? 'Send Test Email' : 'Verify SMTP Handshake'}
                </button>
                <button
                  type="submit"
                  disabled={smtpSaving}
                  className="zed-btn-gold disabled:opacity-60 font-extrabold px-6 py-2.5 rounded-full text-xs"
                >
                  {smtpSaving ? 'Saving & Verifying...' : 'Save & Verify SMTP'}
                </button>
              </div>
            </div>
          </form>

          {/* ADMIN-ONLY FIREBASE & SYSTEM DIAGNOSTICS */}
          <div className="ios-card p-6 md:p-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#C8F900]" /> System &amp; Firebase Diagnostics (Admin Only)
                </h3>
                <p className="text-xs text-zinc-400">
                  Internal database permission and connectivity diagnostics are hidden from public users and visible strictly to verified admins here.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFirebaseDiagLogs(getAdminFirebaseLogs())}
                  className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#C8F900]" /> Refresh
                </button>
                {firebaseDiagLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearAdminFirebaseLogs();
                      setFirebaseDiagLogs([]);
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-xs font-bold text-amber-200"
                  >
                    Clear Buffer
                  </button>
                )}
              </div>
            </div>

            {firebaseDiagLogs.length === 0 ? (
              <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> No database diagnostic warnings recorded during this session.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {firebaseDiagLogs.map((entry, idx) => (
                  <div key={`${entry.timestamp || idx}-${entry.path || 'unknown'}`} className="p-3 rounded-xl bg-[#151520] border border-white/10 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-white uppercase">
                        {entry.operationType} · {entry.path || 'global'}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : 'Recent'}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-300 font-medium break-all">{entry.error}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* CENTRALIZED OFFICIAL YOUTUBE (@ZedvevoVideos) MANAGEMENT */}
      {tab === 'youtube_central' && (
        <div className="space-y-6">
          <div className="ios-card p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              {officialYouTubeStatus?.avatarUrl ? (
                <SmartImage
                  src={officialYouTubeStatus.avatarUrl}
                  alt={officialYouTubeStatus.channelTitle || 'Zedvevo Videos'}
                  fallbackType="avatar"
                  fallbackLabel={officialYouTubeStatus.channelTitle || 'ZV'}
                  className="w-16 h-16 rounded-2xl object-cover border border-white/15"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC] flex items-center justify-center">
                  <Video className="w-7 h-7" />
                </div>
              )}
              <div>
                <p className="text-xs font-bold text-[#C8F900]">
                  Official Channel: {officialYouTubeStatus?.channelHandle || '@ZedvevoVideos'}
                </p>
                <h3 className="font-display text-xl font-extrabold text-white">
                  {officialYouTubeStatus?.channelTitle || 'Zedvevo Videos'}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {officialYouTubeStatus?.connected
                    ? officialYouTubeStatus.channelVerified
                      ? `Verified OAuth Connection · ${(officialYouTubeStatus.videoCount || 0).toLocaleString()} videos`
                      : 'Connected (Channel handle verification pending)'
                    : 'Not connected — authorize the official @ZedvevoVideos Google account to enable central publishing'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={ytConnecting}
                onClick={handleConnectOfficialYT}
                className="zed-btn-gold font-extrabold px-5 py-2.5 rounded-full text-xs transition-colors"
              >
                {ytConnecting
                  ? 'Verifying OAuth...'
                  : officialYouTubeStatus?.connected
                    ? 'Reconnect & Verify @ZedvevoVideos'
                    : 'Connect Official @ZedvevoVideos'}
              </button>
              <button
                type="button"
                disabled={ytConfigSaving}
                onClick={handleForceConfigureYouTube}
                className="bg-[#D946EF]/20 hover:bg-[#D946EF]/30 border border-[#D946EF]/40 disabled:opacity-60 text-[#F0ABFC] font-bold px-4 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5"
              >
                <RotateCw className={`w-3.5 h-3.5 ${ytConfigSaving ? 'animate-spin' : ''}`} />
                {ytConfigSaving ? 'Forcing...' : 'Force Configure & Sync'}
              </button>
              <button
                type="button"
                disabled={ytSyncing}
                onClick={handleSyncOfficialYT}
                className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold px-4 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${ytSyncing ? 'animate-spin' : ''}`} />
                {ytSyncing ? 'Syncing...' : 'Sync Videos'}
              </button>
                <button
                  type="button"
                  disabled={ytConfigSaving}
                  onClick={handleToggleAutoPublishYT}
                  className={`font-bold px-4 py-2.5 rounded-full text-xs border transition-colors ${
                    ytAutoPublish
                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35 hover:bg-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-200 border-amber-400/35 hover:bg-amber-500/25'
                  }`}
                >
                  {ytConfigSaving ? 'Updating...' : ytAutoPublish ? 'Auto-Publish: ON' : 'Auto-Publish: OFF'}
                </button>
                {officialYouTubeStatus?.connected && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await adminDisconnectOfficialYouTube();
                        showSuccess('Official YouTube disconnected.');
                      } catch (err) {
                        showError(err, 'Failed to disconnect official YouTube account.');
                      }
                    }}
                    className="bg-white/10 text-zinc-300 hover:text-white font-bold px-4 py-2.5 rounded-full text-xs border border-white/15"
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </div>

          {/* Admin-Only YouTube Data API & OAuth Credentials */}
          <form onSubmit={handleSaveYouTubeConfig} className="ios-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                  <Key className="w-4 h-4 text-[#C8F900]" /> YouTube API &amp; OAuth Credentials (Admin Only)
                </h4>
                <p className="text-xs text-zinc-400">
                  Encrypted server-side configuration powering live YouTube catalog sync, discovery, and @ZedvevoVideos OAuth publishing. Never visible to non-admin users.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0 text-[11px] font-bold">
                <span
                  className={`px-2.5 py-1 rounded-full border ${
                    ytAdminConfig?.hasApiKey
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                  }`}
                >
                  API Key: {ytAdminConfig?.hasApiKey ? `Connected (${ytAdminConfig.apiKeyMasked})` : 'Not set'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full border ${
                    ytAdminConfig?.hasOauthClientId
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                  }`}
                >
                  OAuth Client: {ytAdminConfig?.hasOauthClientId ? `Connected (${ytAdminConfig.oauthClientIdMasked})` : 'Not set'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">YouTube OAuth Client ID</label>
                <input
                  type="text"
                  value={ytOauthClientIdInput}
                  onChange={(e) => setYtOauthClientIdInput(e.target.value)}
                  placeholder="Google OAuth Client ID"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 font-mono focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Official YouTube Handle</label>
                <input
                  type="text"
                  value={ytOfficialHandleInput}
                  onChange={(e) => setYtOfficialHandleInput(e.target.value)}
                  placeholder="@ZedvevoVideos"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>

            {typeof window !== 'undefined' && (
              <div className="rounded-xl bg-[#151520] border border-white/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-white">
                    Authorized JavaScript Origin (fixes Error 400: origin_mismatch)
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-0.5 break-all">
                    In Google Cloud Console → APIs &amp; Services → Credentials → your OAuth 2.0 Web Client ID, add BOTH{' '}
                    <code className="font-mono font-bold text-[#C8F900] bg-[#0B0B12] px-1.5 py-0.5 rounded border border-white/15">
                      https://www.zedvevo.xyz
                    </code>{' '}
                    and{' '}
                    <code className="font-mono font-bold text-[#C8F900] bg-[#0B0B12] px-1.5 py-0.5 rounded border border-white/15">
                      https://zedvevo.xyz
                    </code>
                    {window.location.origin !== 'https://www.zedvevo.xyz' &&
                    window.location.origin !== 'https://zedvevo.xyz' ? (
                      <>
                        {' '}
                        plus{' '}
                        <code className="font-mono font-bold text-[#C8F900] bg-[#0B0B12] px-1.5 py-0.5 rounded border border-white/15">
                          {window.location.origin}
                        </code>
                      </>
                    ) : null}{' '}
                    with no trailing slash.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const origin = window.location.origin;
                    if (navigator.clipboard?.writeText) {
                      navigator.clipboard
                        .writeText(origin)
                        .then(() => showSuccess(`Copied origin: ${origin}`))
                        .catch(() => showSuccess(`Copy this origin: ${origin}`));
                    } else {
                      showSuccess(`Copy this origin: ${origin}`);
                    }
                  }}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-white"
                >
                  <Copy className="w-3.5 h-3.5 text-[#C8F900]" />
                  Copy Origin
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-bold text-zinc-200">YouTube Data API Key</span>
                  <span className={ytAdminConfig?.hasApiKey ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                    {ytAdminConfig?.hasApiKey ? `Saved (${ytAdminConfig.apiKeyMasked})` : 'Not set'}
                  </span>
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={ytApiKeyInput}
                  onChange={(e) => setYtApiKeyInput(e.target.value)}
                  placeholder={ytAdminConfig?.hasApiKey ? 'Leave blank to keep existing API key' : 'Enter YouTube API Key'}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-bold text-zinc-200">OAuth Client Secret</span>
                  <span className={ytAdminConfig?.hasOauthClientSecret ? 'text-emerald-300 font-bold' : 'text-zinc-400'}>
                    {ytAdminConfig?.hasOauthClientSecret ? 'Saved' : 'Optional'}
                  </span>
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={ytOauthSecretInput}
                  onChange={(e) => setYtOauthSecretInput(e.target.value)}
                  placeholder={ytAdminConfig?.hasOauthClientSecret ? 'Leave blank to keep' : 'Optional Client Secret'}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-bold text-zinc-200">Channel Refresh Token</span>
                  <span className={ytAdminConfig?.hasRefreshToken ? 'text-emerald-300 font-bold' : 'text-zinc-400'}>
                    {ytAdminConfig?.hasRefreshToken ? 'Saved' : 'Optional'}
                  </span>
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={ytRefreshTokenInput}
                  onChange={(e) => setYtRefreshTokenInput(e.target.value)}
                  placeholder={ytAdminConfig?.hasRefreshToken ? 'Leave blank to keep' : 'Optional Refresh Token'}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>

            {ytTestResult && (
              <div
                className={`rounded-xl p-3 text-xs border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  ytTestResult.ok
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                    : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                }`}
              >
                <div className="flex items-start gap-2">
                  {ytTestResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <p className="font-bold">{ytTestResult.message}</p>
                </div>
                {!ytTestResult.ok && (
                  <button
                    type="button"
                    disabled={ytConfigSaving}
                    onClick={handleForceConfigureYouTube}
                    className="shrink-0 zed-btn-gold disabled:opacity-60 font-extrabold px-3.5 py-1.5 rounded-full text-[11px] inline-flex items-center gap-1"
                  >
                    <RotateCw className={`w-3 h-3 ${ytConfigSaving ? 'animate-spin' : ''}`} />
                    Force Configure
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={ytConfigSaving}
                className="zed-btn-gold disabled:opacity-60 font-extrabold py-2.5 px-5 rounded-full text-xs transition-colors"
              >
                {ytConfigSaving ? 'Encrypting & Saving...' : 'Save YouTube Config'}
              </button>
              <button
                type="button"
                disabled={ytConfigSaving}
                onClick={handleForceConfigureYouTube}
                className="bg-[#D946EF]/20 hover:bg-[#D946EF]/30 border border-[#D946EF]/40 disabled:opacity-60 text-[#F0ABFC] font-bold py-2.5 px-4 rounded-full text-xs inline-flex items-center gap-1.5"
              >
                <RotateCw className={`w-3.5 h-3.5 ${ytConfigSaving ? 'animate-spin' : ''}`} />
                {ytConfigSaving ? 'Forcing...' : 'Force Configure & Sync'}
              </button>
              <button
                type="button"
                disabled={ytTesting}
                onClick={handleTestYouTube}
                className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold py-2.5 px-4 rounded-full text-xs inline-flex items-center gap-1.5"
              >
                <Wifi className="w-3.5 h-3.5 text-[#C8F900]" />
                {ytTesting ? 'Testing...' : 'Test YouTube Connection'}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-3">
              <h4 className="font-display font-extrabold text-base text-white">
                Central Video Upload Queue & Retries ({youtubeUploadJobs.length})
              </h4>
              {youtubeUploadJobs.length === 0 ? (
                <p className="text-xs text-zinc-400">No central video uploads recorded yet.</p>
              ) : (
                <div className="divide-y divide-white/10 max-h-96 overflow-y-auto">
                  {youtubeUploadJobs.map((job) => (
                    <div key={job.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          {job.title} <span className="font-normal text-zinc-400">by {job.artistName}</span>
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {job.status === 'failed'
                            ? job.errorMessage || 'Upload failed'
                            : job.youtubeId
                              ? `Published ID: ${job.youtubeId}`
                              : `Progress: ${job.progress}%`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                            job.status === 'completed'
                              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                              : job.status === 'failed'
                                ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                                : 'bg-[#D946EF]/15 border-[#D946EF]/35 text-[#F0ABFC]'
                          }`}
                        >
                          {job.status}
                        </span>
                        {job.status === 'failed' && job.retryFileUrl && (
                          <button
                            type="button"
                            disabled={retryingJobId === job.id}
                            onClick={() => handleRetryJob(job)}
                            className="px-3 py-1 rounded-full zed-btn-gold font-extrabold text-[11px] inline-flex items-center gap-1"
                          >
                            <RotateCw className={`w-3 h-3 ${retryingJobId === job.id ? 'animate-spin' : ''}`} />
                            {retryingJobId === job.id ? 'Retrying...' : 'Retry'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ios-card p-6 space-y-3">
              <h4 className="font-display font-extrabold text-base text-white">
                Publishing History Log ({youtubeUploadHistory.length})
              </h4>
              {youtubeUploadHistory.length === 0 ? (
                <p className="text-xs text-zinc-400">No central publishing history entries yet.</p>
              ) : (
                <div className="divide-y divide-white/10 max-h-96 overflow-y-auto">
                  {youtubeUploadHistory.map((h) => (
                    <div key={h.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{h.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {h.artistName} · {h.channelHandle || '@ZedvevoVideos'}{' '}
                          {h.youtubeId ? `· ${h.youtubeId}` : ''}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 border ${
                          h.status === 'completed'
                            ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                            : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                        }`}
                      >
                        {h.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PODCASTS BY ZEDVEVO MANAGEMENT */}
      {tab === 'podcasts' && (
        <div className="space-y-6">
          <AdminPodcastYouTubeChannels onSuccess={showSuccess} onError={showError} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Create / Edit Podcast Show */}
            <form onSubmit={handleSavePodcastShow} className="ios-card p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                  <Podcast className="w-4 h-4 text-[#C8F900]" />
                  {editingPodcast ? 'Edit Podcast Show' : 'Create Podcast Show'}
                </h3>
                {editingPodcast && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPodcast(null);
                      setPodTitle('');
                      setPodHostName('');
                      setPodHostBio('');
                      setPodDesc('');
                      setPodScheduledAt('');
                    }}
                    className="text-xs font-bold text-[#C8F900] hover:underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={podTitle}
                  onChange={(e) => setPodTitle(e.target.value)}
                  placeholder="Podcast Show Title"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <input
                  type="text"
                  required
                  value={podHostName}
                  onChange={(e) => setPodHostName(e.target.value)}
                  placeholder="Host Name"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={podCategory}
                  onChange={(e) => setPodCategory(e.target.value)}
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                >
                  <option value="Music Talk" className="bg-[#151520] text-white">Music Talk</option>
                  <option value="Interviews" className="bg-[#151520] text-white">Interviews</option>
                  <option value="Culture" className="bg-[#151520] text-white">Culture</option>
                  <option value="Industry" className="bg-[#151520] text-white">Industry</option>
                  <option value="Comedy" className="bg-[#151520] text-white">Comedy</option>
                  <option value="Lifestyle" className="bg-[#151520] text-white">Lifestyle</option>
                  <option value="Faith & Motivation" className="bg-[#151520] text-white">Faith & Motivation</option>
                </select>
                <input
                  type="datetime-local"
                  value={podScheduledAt}
                  onChange={(e) => setPodScheduledAt(e.target.value)}
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  title="Optional release schedule"
                />
              </div>

              <textarea
                value={podDesc}
                onChange={(e) => setPodDesc(e.target.value)}
                placeholder="Show description..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm h-16 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <input
                type="text"
                value={podHostBio}
                onChange={(e) => setPodHostBio(e.target.value)}
                placeholder="Host bio (optional)"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />

              <div className="grid grid-cols-2 gap-3">
                <label className="block bg-[#151520] border border-dashed border-white/20 rounded-xl p-2.5 text-center text-xs font-bold text-zinc-200 cursor-pointer truncate">
                  {podCoverFile ? podCoverFile.name : 'Show Artwork (Device)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPodCoverFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
                <label className="block bg-[#151520] border border-dashed border-white/20 rounded-xl p-2.5 text-center text-xs font-bold text-zinc-200 cursor-pointer truncate">
                  {podHostAvatarFile ? podHostAvatarFile.name : 'Host Avatar (Optional)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPodHostAvatarFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-4 text-xs font-semibold text-zinc-200">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={podPublished} onChange={(e) => setPodPublished(e.target.checked)} className="accent-[#C8F900]" />
                  Published
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={podFeatured} onChange={(e) => setPodFeatured(e.target.checked)} className="accent-[#C8F900]" />
                  Featured
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={podExclusive} onChange={(e) => setPodExclusive(e.target.checked)} className="accent-[#C8F900]" />
                  Zedvevo Exclusive
                </label>
              </div>

              <button
                type="submit"
                disabled={podSubmitting}
                className="w-full zed-btn-gold font-extrabold py-2.5 rounded-full text-xs transition-colors"
              >
                {podSubmitting ? 'Saving Show...' : editingPodcast ? 'Save Show Changes' : 'Create Podcast Show'}
              </button>
            </form>

            {/* Upload Podcast Episode + Announcement */}
            <div className="space-y-6">
              <form onSubmit={handleCreateEpisode} className="ios-card p-6 space-y-3">
                <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[#C8F900]" /> Upload Podcast Episode
                </h3>

                <select
                  value={epPodcastId || allPodcastsAdmin[0]?.id || ''}
                  onChange={(e) => setEpPodcastId(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                  required
                >
                  {allPodcastsAdmin.length === 0 ? (
                    <option value="" className="bg-[#151520] text-white">Create a Podcast Show first</option>
                  ) : (
                    allPodcastsAdmin.map((show) => (
                      <option key={show.id} value={show.id} className="bg-[#151520] text-white">
                        {show.title} ({show.hostName})
                      </option>
                    ))
                  )}
                </select>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={epTitle}
                    onChange={(e) => setEpTitle(e.target.value)}
                    placeholder="Episode Title"
                    className="sm:col-span-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={epNumber}
                    onChange={(e) => setEpNumber(e.target.value)}
                    placeholder="Ep #"
                    className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>

                <textarea
                  value={epDesc}
                  onChange={(e) => setEpDesc(e.target.value)}
                  placeholder="Episode summary or show notes..."
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm h-16 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block bg-[#151520] border border-dashed border-white/20 rounded-xl p-2.5 text-center text-xs font-bold text-zinc-200 cursor-pointer truncate">
                    {epAudioFile ? epAudioFile.name : 'Audio File (MP3/WAV/M4A)'}
                    <input
                      type="file"
                      accept="audio/*,.mp3,.mpga,.mp2,.wav,.wave,.bwf,.flac,.m4a,.aac,.ogg,.opus,.amr"
                      onChange={(e) => setEpAudioFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                  <label className="block bg-[#151520] border border-dashed border-white/20 rounded-xl p-2.5 text-center text-xs font-bold text-zinc-200 cursor-pointer truncate">
                    {epCoverFile ? epCoverFile.name : 'Episode Cover (Optional)'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => setEpCoverFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <input
                    type="datetime-local"
                    value={epScheduledAt}
                    onChange={(e) => setEpScheduledAt(e.target.value)}
                    className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  />
                  <div className="flex flex-wrap gap-3 text-xs font-semibold text-zinc-200">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={epPublished} onChange={(e) => setEpPublished(e.target.checked)} className="accent-[#C8F900]" />
                      Live
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={epFeatured} onChange={(e) => setEpFeatured(e.target.checked)} className="accent-[#C8F900]" />
                      Featured
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={epExclusive} onChange={(e) => setEpExclusive(e.target.checked)} className="accent-[#C8F900]" />
                      Exclusive
                    </label>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={epSubmitting || allPodcastsAdmin.length === 0}
                  className="w-full zed-btn-gold disabled:opacity-60 font-extrabold py-2.5 rounded-full text-xs transition-colors"
                >
                  {epSubmitting ? 'Uploading Episode...' : 'Publish Podcast Episode'}
                </button>
              </form>

              <div className="ios-card p-5 space-y-2.5">
                <h4 className="font-bold text-sm text-white">Publish Podcast Announcement</h4>
                <input
                  type="text"
                  value={podAnnouncementShow}
                  onChange={(e) => setPodAnnouncementShow(e.target.value)}
                  placeholder="Podcast Title (Optional)"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={podAnnouncementText}
                    onChange={(e) => setPodAnnouncementText(e.target.value)}
                    placeholder="e.g. New Podcast Episode Drops Tonight at 8PM!"
                    className="flex-1 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const trimmed = podAnnouncementText.trim().slice(0, 300);
                      if (!trimmed) return;
                      try {
                        await adminPublishPodcastAnnouncement(trimmed, podAnnouncementShow.trim() || undefined);
                        setPodAnnouncementText('');
                        setPodAnnouncementShow('');
                        showSuccess('Podcast announcement published to header bar & feed.');
                      } catch (err) {
                        showError(err, 'Failed to publish podcast announcement.');
                      }
                    }}
                    className="zed-btn-gold font-extrabold px-4 py-2 rounded-full text-xs shrink-0 transition-colors"
                  >
                    Announce
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Shows & Episodes Lists */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-white">Podcast Shows ({allPodcastsAdmin.length})</h4>
              <div className="divide-y divide-white/10 max-h-96 overflow-y-auto">
                {allPodcastsAdmin.map((show) => (
                  <div key={show.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <SmartImage src={show.coverUrl} alt={show.title} fallbackType="music" fallbackLabel={show.title} className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/10" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{show.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {show.hostName} · {show.category} · {show.episodesCount} episodes
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminUpdatePodcast(show.id, { featured: !show.featured });
                            showSuccess(show.featured ? 'Removed podcast from featured.' : 'Marked podcast as featured.');
                          } catch (err) {
                            showError(err, 'Failed to update podcast.');
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                          show.featured ? 'zed-btn-gold' : 'bg-white/10 text-zinc-400 border border-white/10'
                        }`}
                      >
                        Featured
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPodcast(show);
                          setPodTitle(show.title);
                          setPodHostName(show.hostName);
                          setPodHostBio(show.hostBio || '');
                          setPodCategory(show.category);
                          setPodDesc(show.description || '');
                          setPodScheduledAt(show.scheduledAt || '');
                          setPodFeatured(Boolean(show.featured));
                          setPodExclusive(Boolean(show.exclusive));
                          setPodPublished(show.isPublished);
                        }}
                        className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminDeletePodcast(show.id);
                            showSuccess(`Deleted podcast "${show.title}".`);
                          } catch (err) {
                            showError(err, 'Failed to delete podcast.');
                          }
                        }}
                        className="p-1.5 text-zinc-400 hover:text-rose-400"
                        title="Delete Podcast"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-white">Podcast Episodes ({allEpisodesAdmin.length})</h4>
              <div className="divide-y divide-white/10 max-h-96 overflow-y-auto">
                {allEpisodesAdmin.map((ep) => (
                  <div key={ep.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        Ep. {ep.episodeNumber}: {ep.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {ep.podcastTitle} · {ep.duration} · {ep.plays} plays
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminUpdatePodcastEpisode(ep.id, { isPublished: !ep.isPublished });
                            showSuccess(ep.isPublished ? 'Episode hidden from public.' : 'Episode set to live.');
                          } catch (err) {
                            showError(err, 'Failed to update episode status.');
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                          ep.isPublished
                            ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                            : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                        }`}
                      >
                        {ep.isPublished ? 'Live' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminUpdatePodcastEpisode(ep.id, { featured: !ep.featured });
                            showSuccess(ep.featured ? 'Removed episode from featured.' : 'Marked episode as featured.');
                          } catch (err) {
                            showError(err, 'Failed to update episode.');
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                          ep.featured ? 'zed-btn-gold' : 'bg-white/10 text-zinc-400 border border-white/10'
                        }`}
                      >
                        Featured
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminDeletePodcastEpisode(ep.id);
                            showSuccess(`Deleted episode "${ep.title}".`);
                          } catch (err) {
                            showError(err, 'Failed to delete episode.');
                          }
                        }}
                        className="p-1.5 text-zinc-400 hover:text-rose-400"
                        title="Delete Episode"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WEEKLY TOP 5 SONGS CHART MANAGER */}
      {tab === 'top5' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="ios-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-extrabold text-base text-white">
                  Top 5 Songs of the Week ({weeklyPeriodInfo.weekStart} – {weeklyPeriodInfo.weekEnd})
                </h3>
                <p className="text-xs text-zinc-400">
                  Computed from real weekly streams, unique listeners, and likes. Customize or override positions #1–#5 below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTop5Draft(computedWeeklyRankings.slice(0, 5));
                  setStatusMessage('Reset Top 5 draft to live automated metrics. Click "Publish Top 5 Chart" to save.');
                }}
                className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold"
              >
                Auto-Fill Live Metrics
              </button>
            </div>

            {top5Draft.length === 0 ? (
              <p className="text-xs text-zinc-400">No published tracks available yet for the weekly chart.</p>
            ) : (
              <div className="space-y-3">
                {top5Draft.map((entry, idx) => (
                  <div key={`${entry.rank}-${idx}`} className="p-3 rounded-2xl bg-[#151520] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full zed-btn-gold text-xs font-extrabold">
                        #{idx + 1}
                      </span>
                      <select
                        value={entry.trackId}
                        onChange={(e) => {
                          const picked = masterTracks.find((t) => t.id === e.target.value);
                          if (!picked) return;
                          const matchedMetric = computedWeeklyRankings.find((c) => c.trackId === picked.id);
                          setTop5Draft((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    rank: idx + 1,
                                    trackId: picked.id,
                                    title: picked.title,
                                    artistId: picked.artistId,
                                    artistName: picked.artistName,
                                    coverUrl: picked.coverUrl,
                                    weeklyStreams: matchedMetric?.weeklyStreams ?? picked.plays,
                                    totalStreams: picked.plays,
                                    weeklyLikes: picked.likes,
                                    uniqueListeners: matchedMetric?.uniqueListeners ?? 0,
                                    score: matchedMetric?.score ?? picked.plays + picked.likes * 3,
                                    isOverride: true,
                                  }
                                : item
                            )
                          );
                        }}
                        className="flex-1 bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                      >
                        {masterTracks.map((t) => (
                          <option key={t.id} value={t.id} className="bg-[#151520] text-white">
                            {t.title} — {t.artistName} ({t.plays} plays)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setTop5Draft((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, featured: !item.featured } : item))
                          )
                        }
                        className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${
                          entry.featured ? 'zed-btn-gold' : 'bg-white/10 text-zinc-400 border border-white/15'
                        }`}
                      >
                        {entry.featured ? 'Featured' : 'Feature'}
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-400 tabular-nums">
                      Weekly streams: {entry.weeklyStreams} · Unique listeners: {entry.uniqueListeners} · Likes: {entry.weeklyLikes} · Score: {Math.round(entry.score)}
                      {(() => {
                        const t = masterTracks.find((m) => m.id === entry.trackId);
                        const label = formatReleasedAgo(t?.createdAt, t?.releaseDate);
                        return label ? ` · ${label}` : null;
                      })()}
                    </p>
                  </div>
                ))}

                <button
                  type="button"
                  disabled={savingTop5}
                  onClick={handlePublishTop5}
                  className="w-full zed-btn-gold font-extrabold py-3 rounded-full text-xs"
                >
                  {savingTop5 ? 'Publishing Top 5...' : 'Publish Top 5 Songs of the Week'}
                </button>
              </div>
            )}
          </div>

          <div className="ios-card p-6 space-y-3">
            <h4 className="font-display font-extrabold text-base text-white">
              Live Automated Weekly Contenders
            </h4>
            <div className="divide-y divide-white/10">
              {computedWeeklyRankings.slice(0, 10).map((item, i) => {
                const t = masterTracks.find((m) => m.id === item.trackId);
                const uploadedLabel = formatReleasedAgo(t?.createdAt, t?.releaseDate);
                return (
                <div key={item.trackId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-center font-extrabold text-[#FACC15] tabular-nums">#{i + 1}</span>
                    <SmartImage src={item.coverUrl} alt={item.title} fallbackType="music" fallbackLabel={item.title} className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/10" />
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {item.artistName}
                        {uploadedLabel ? ` · ${uploadedLabel}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0 text-[11px] text-zinc-400">
                    <p className="font-bold text-zinc-200">{item.weeklyStreams} wk plays</p>
                    <p>{item.uniqueListeners} listeners · {item.weeklyLikes} likes</p>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ADVERTISING & ANALYTICS DASHBOARD */}
      {tab === 'ads' && (
        <div className="space-y-6">
          <div className="ios-card p-4 zed-discover-gradient text-white flex flex-wrap items-center justify-between gap-3 border border-white/15">
            <div className="space-y-0.5">
              <p className="text-xs font-extrabold flex items-center gap-1.5 text-[#C8F900]">
                <Sparkles className="w-3.5 h-3.5" /> Adsterra Integration Settings
              </p>
              <p className="text-xs text-white/90">
                {adminSettings.adsterraConfig?.enabled
                  ? `Active on Home Hero, Music, Videos, Podcasts & Between Listings${adminSettings.adsterraConfig.publisherId ? ` · Publisher ${adminSettings.adsterraConfig.publisherId}` : ''}`
                  : 'Configure Adsterra Publisher ID, Ad Unit / Zone IDs, and complete HTML/JS ad codes below.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                document.getElementById('adsterra-integration-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="px-4 py-2 rounded-full zed-btn-gold text-xs font-extrabold shrink-0 transition-colors"
            >
              Configure Adsterra Settings
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Total Impressions</span>
              <h4 className="text-2xl font-extrabold text-white mt-1 tabular-nums">
                {formatCompactMetric(totalAdImpressions)}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Total Clicks</span>
              <h4 className="text-2xl font-extrabold text-[#C8F900] mt-1 tabular-nums">
                {formatCompactMetric(totalAdClicks)}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Average CTR</span>
              <h4 className="text-2xl font-extrabold text-white mt-1 tabular-nums">{overallCtr}%</h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Active Campaigns</span>
              <h4 className="text-2xl font-extrabold text-emerald-300 mt-1 tabular-nums">
                {advertisements.filter((a) => a.active).length} / {advertisements.length}
              </h4>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveAd} className="ios-card p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-[#C8F900]" />
                  {editingAdId ? 'Edit Advertisement Campaign' : 'Create Ad / Code Placement'}
                </h3>
                {editingAdId && (
                  <button
                    type="button"
                    onClick={resetAdForm}
                    className="text-xs font-bold text-[#C8F900] hover:underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <input
                type="text"
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                placeholder="Campaign Title"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                required
              />
              <input
                type="text"
                value={adDescription}
                onChange={(e) => setAdDescription(e.target.value)}
                placeholder="Promotional copy / tagline (optional)"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Provider</label>
                  <select
                    value={adProvider}
                    onChange={(e) => {
                      const next = e.target.value as AdProvider;
                      setAdProvider(next);
                      if (next === 'Adsterra' && !adPublisherId && adminSettings.adsterraPublisherId) {
                        setAdPublisherId(adminSettings.adsterraPublisherId);
                      }
                    }}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="Direct" className="bg-[#151520] text-white">Direct Sponsor</option>
                    <option value="Adsterra" className="bg-[#151520] text-white">Adsterra</option>
                    <option value="AdMaven" className="bg-[#151520] text-white">AdMaven</option>
                    <option value="HilltopAds" className="bg-[#151520] text-white">HilltopAds</option>
                    <option value="AdMob" className="bg-[#151520] text-white">AdMob</option>
                    <option value="Google Ads" className="bg-[#151520] text-white">Google Ads</option>
                    <option value="Google AdSense" className="bg-[#151520] text-white">Google AdSense</option>
                    <option value="Custom Ad Network" className="bg-[#151520] text-white">Custom Ad Network</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Creative Type</label>
                  <select
                    value={adMediaType}
                    onChange={(e) => setAdMediaType(e.target.value as 'image' | 'video' | 'html' | 'script')}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="image" className="bg-[#151520] text-white">Image Banner</option>
                    <option value="video" className="bg-[#151520] text-white">Promo Video</option>
                    <option value="html" className="bg-[#151520] text-white">Custom HTML Ad</option>
                    <option value="script" className="bg-[#151520] text-white">Ad Network Script</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Ad Format</label>
                  <select
                    value={adFormat}
                    onChange={(e) => setAdFormat(e.target.value as AdvertisementFormat)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="banner" className="bg-[#151520] text-white">Banner Ad</option>
                    <option value="native_banner" className="bg-[#151520] text-white">Adsterra Native Banner</option>
                    <option value="social_bar" className="bg-[#151520] text-white">Adsterra Social Bar</option>
                    <option value="popunder" className="bg-[#151520] text-white">Popunder (All Video Sections &amp; Download Buttons)</option>
                    <option value="direct_link" className="bg-[#151520] text-white">Adsterra Direct Link</option>
                    <option value="display" className="bg-[#151520] text-white">Display Ad</option>
                    <option value="responsive" className="bg-[#151520] text-white">Responsive Ad</option>
                    <option value="native" className="bg-[#151520] text-white">Native Ad</option>
                    <option value="video" className="bg-[#151520] text-white">Video Ad</option>
                    <option value="interstitial" className="bg-[#151520] text-white">Interstitial Ad</option>
                    <option value="promotional_banner" className="bg-[#151520] text-white">Promotional Banner</option>
                    <option value="sponsored_content" className="bg-[#151520] text-white">Sponsored Content</option>
                    <option value="custom_html" className="bg-[#151520] text-white">Custom HTML</option>
                    <option value="ad_network_script" className="bg-[#151520] text-white">Ad Network Script</option>
                  </select>
                </div>
              </div>

              {(adProvider === 'Adsterra' ||
                adProvider === 'AdMaven' ||
                adProvider === 'HilltopAds' ||
                adProvider === 'AdMob' ||
                adProvider === 'Google Ads' ||
                adProvider === 'Google AdSense' ||
                adProvider === 'Custom Ad Network' ||
                adMediaType === 'script' ||
                adMediaType === 'html' ||
                Boolean(adZoneId)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#151520] border border-white/10 rounded-xl p-2.5">
                  <div>
                    <label className="text-[10px] font-bold text-zinc-200 block mb-0.5">
                      Publisher ID (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={64}
                      value={adPublisherId}
                      onChange={(e) => setAdPublisherId(e.target.value)}
                      placeholder={adminSettings.adsterraPublisherId || 'Adsterra Publisher ID'}
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-zinc-200 block mb-0.5">
                      Ad Unit / Zone ID
                    </label>
                    <input
                      type="text"
                      maxLength={128}
                      value={adZoneId}
                      onChange={(e) => setAdZoneId(e.target.value)}
                      placeholder="Adsterra Zone / Unit Key ID"
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-1">
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Placement Zone</label>
                  <select
                    value={adPlacement}
                    onChange={(e) => setAdPlacement(e.target.value as AdvertisementPlacement)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="all_placements" className="bg-[#151520] text-white">Everywhere (All Video, Music &amp; Feed Zones)</option>
                    <option value="video_player_below" className="bg-[#151520] text-white">Video Player: Below Playing Video</option>
                    <option value="music_player_art" className="bg-[#151520] text-white">Music Player: Track Artwork</option>
                    <option value="home_above" className="bg-[#151520] text-white">Home: Above Content</option>
                    <option value="homepage_hero" className="bg-[#151520] text-white">Home: Hero Banner</option>
                    <option value="home_below_featured" className="bg-[#151520] text-white">Home: Below Featured Artists</option>
                    <option value="home_between_sections" className="bg-[#151520] text-white">Home: Between Sections</option>
                    <option value="home_between_collections" className="bg-[#151520] text-white">Home: Between Collections</option>
                    <option value="music" className="bg-[#151520] text-white">Music: Top Banner</option>
                    <option value="music_between_albums" className="bg-[#151520] text-white">Music: Between Albums</option>
                    <option value="music_discovery" className="bg-[#151520] text-white">Music: Discovery</option>
                    <option value="videos" className="bg-[#151520] text-white">Videos: Top Banner</option>
                    <option value="videos_between_collections" className="bg-[#151520] text-white">Videos: Between Sections</option>
                    <option value="videos_discovery" className="bg-[#151520] text-white">Videos: Discovery</option>
                    <option value="podcasts" className="bg-[#151520] text-white">Podcasts: Page</option>
                    <option value="podcasts_between_collections" className="bg-[#151520] text-white">Podcasts: Between Shows</option>
                    <option value="artists_discovery" className="bg-[#151520] text-white">Artists: Directory</option>
                    <option value="artist_profile" className="bg-[#151520] text-white">Artists: Profile</option>
                    <option value="search" className="bg-[#151520] text-white">Search: Top</option>
                    <option value="search_between_groups" className="bg-[#151520] text-white">Search: Between Results</option>
                    <option value="library" className="bg-[#151520] text-white">Library Page</option>
                    <option value="between_collections" className="bg-[#151520] text-white">Feed / Between Collections</option>
                    <option value="promotional_banner" className="bg-[#151520] text-white">Global Bottom Banner</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Priority Weight</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={adPriority}
                    onChange={(e) => setAdPriority(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Device Targeting</label>
                  <select
                    value={adDeviceTargeting}
                    onChange={(e) => setAdDeviceTargeting(e.target.value as DeviceTargeting)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="all" className="bg-[#151520] text-white">All Devices</option>
                    <option value="mobile" className="bg-[#151520] text-white">Mobile Only</option>
                    <option value="desktop" className="bg-[#151520] text-white">Desktop Only</option>
                  </select>
                </div>
              </div>

              {(adMediaType === 'html' || adMediaType === 'script') ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-zinc-200">
                      Any Ad HTML / Ad Network Script Code (Live Real-Time)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAdPreview((p) => !p)}
                      className="text-[11px] font-bold text-[#C8F900] inline-flex items-center gap-1 hover:underline"
                    >
                      <Eye className="w-3.5 h-3.5" /> {showAdPreview ? 'Hide Preview' : 'Live Preview'}
                    </button>
                  </div>
                  <textarea
                    value={adCode}
                    onChange={(e) => setAdCode(e.target.value)}
                    rows={5}
                    placeholder="Paste ANY Adsterra, Google AdSense, Monetag, PropellerAds, iframe, or custom HTML/JS ad tag — updates live across videos, music player artwork, and feeds..."
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  {showAdPreview && adCode.trim() && (
                    <div className="border border-[#C8F900]/30 rounded-2xl overflow-hidden bg-[#0B0B12]">
                      <div className="px-3 py-1.5 bg-[#151520] text-[10px] font-bold text-zinc-200 border-b border-white/10">
                        Sandboxed Preview ({adFormat})
                      </div>
                      <SandboxedAdCodeFrame adCode={adCode} title={adTitle || 'Preview'} adFormat={adFormat} />
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <input
                    type="url"
                    value={adTargetUrl}
                    onChange={(e) => setAdTargetUrl(e.target.value)}
                    placeholder="Target Destination URL (https://...)"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <label className="block bg-[#151520] border border-dashed border-white/20 rounded-xl p-3 text-center text-xs font-bold text-zinc-200 cursor-pointer">
                    {adCreativeFile
                      ? adCreativeFile.name
                      : adMediaType === 'video'
                        ? 'Upload Promotional Video (MP4 / WEBM)'
                        : 'Upload Banner Creative Image (JPG / PNG / WEBP)'}
                    <input
                      type="file"
                      accept={
                        adMediaType === 'video'
                          ? 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov'
                          : 'image/jpeg,image/png,image/webp'
                      }
                      onChange={(e) => setAdCreativeFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                </>
              )}

              <input
                type="text"
                value={adTargetSections}
                onChange={(e) => setAdTargetSections(e.target.value)}
                placeholder="Target Sections (optional, comma-separated: trending_music, popular_albums)"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Start Date</label>
                  <input
                    type="date"
                    value={adStartDate}
                    onChange={(e) => setAdStartDate(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-2 py-1.5 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">End Date</label>
                  <input
                    type="date"
                    value={adEndDate}
                    onChange={(e) => setAdEndDate(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-2 py-1.5 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Freq (hrs)</label>
                  <input
                    type="number"
                    min={0}
                    value={adFreqHours}
                    onChange={(e) => setAdFreqHours(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-2 py-1.5 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-0.5">Max / Session</label>
                  <input
                    type="number"
                    min={1}
                    value={adMaxSession}
                    onChange={(e) => setAdMaxSession(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-2 py-1.5 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={adSubmitting}
                className="w-full zed-btn-gold font-extrabold py-2.5 rounded-full text-xs transition-colors"
              >
                {adSubmitting
                  ? 'Saving Advertisement...'
                  : editingAdId
                    ? 'Save Campaign Updates'
                    : 'Launch Advertisement Campaign'}
              </button>
            </form>

            <div className="ios-card p-6 space-y-4">
              <h3 className="font-display font-extrabold text-base text-white">
                All Campaigns ({advertisements.length})
              </h3>
              <div className="divide-y divide-white/10 max-h-[460px] overflow-y-auto">
                {advertisements.map((ad) => {
                  const ctr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(1) : '0.0';
                  return (
                    <div key={ad.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {ad.title} ·{' '}
                          <span className="uppercase text-[10px] text-[#C8F900]">
                            {ad.adFormat || ad.mediaType}
                          </span>
                        </p>
                        <p className="text-[11px] text-zinc-400 tabular-nums">
                          {ad.provider} · {ad.placement}
                          {ad.zoneId ? ` · Zone ${ad.zoneId}` : ''} · P{ad.priority ?? 0} · {ad.deviceTargeting || 'all'} ·{' '}
                          {ad.impressions} impr · {ad.clicks} clicks ({ctr}% CTR)
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditAd(ad)}
                          className="p-1.5 text-zinc-400 hover:text-[#C8F900]"
                          title="Edit Ad"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminToggleAdvertisement(ad.id, !ad.active);
                              showSuccess(ad.active ? `Paused campaign "${ad.title}".` : `Activated campaign "${ad.title}".`);
                            } catch (err) {
                              showError(err, 'Failed to toggle advertisement status.');
                            }
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-bold border ${
                            ad.active
                              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                              : 'bg-white/10 border-white/15 text-zinc-400'
                          }`}
                        >
                          {ad.active ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminDeleteAdvertisement(ad.id);
                              showSuccess(`Deleted advertisement "${ad.title}".`);
                            } catch (err) {
                              showError(err, 'Failed to delete advertisement.');
                            }
                          }}
                          className="p-1.5 text-zinc-400 hover:text-rose-400"
                          title="Delete Ad"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {adAnalyticsEvents.length > 0 && (
                <div className="pt-3 border-t border-white/10">
                  <p className="text-[11px] font-bold text-zinc-400 mb-1.5">Recent Telemetry Events</p>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {adAnalyticsEvents.slice(0, 10).map((ev) => (
                      <div key={ev.id} className="flex justify-between text-[11px] text-zinc-200">
                        <span className="truncate">{ev.adTitle || ev.adId}</span>
                        <span className="font-bold capitalize text-[#C8F900] shrink-0">
                          {ev.eventType} ({ev.placement})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <AdminAdsterraSection onSuccess={showSuccess} onError={showError} />
        </div>
      )}

      {/* BRANDING & APPEARANCE */}
      {tab === 'branding' && (
        <form onSubmit={handleSaveBranding} className="ios-card p-6 md:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Palette className="w-5 h-5 text-[#C8F900]" /> Brand Identity, Logos, SEO &amp; Social Links
              </h3>
              <p className="text-xs text-zinc-400">
                Upload custom platform logo, favicon, hero banner, background image, and configure SEO metadata, social links, and Obsidian Lime colors live.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPrimaryColor('#05050A');
                setSecondaryColor('#11111A');
                setAccentColor('#C8F900');
              }}
              className="text-xs font-bold text-[#C8F900] hover:underline"
            >
              Reset Obsidian Lime Colors
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">App Name</label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Tagline / Subtitle</label>
              <input
                type="text"
                value={appDescription}
                onChange={(e) => setAppDescription(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Top Announcement Bar (Optional)</label>
              <input
                type="text"
                value={announcementText}
                onChange={(e) => setAnnouncementText(e.target.value)}
                placeholder="e.g. New Podcast Episode Live Now!"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[#151520] rounded-2xl p-3 border border-white/10 flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200">Primary Backdrop</span>
              <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer bg-transparent" />
            </div>
            <div className="bg-[#151520] rounded-2xl p-3 border border-white/10 flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200">Secondary Surface</span>
              <input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer bg-transparent" />
            </div>
            <div className="bg-[#151520] rounded-2xl p-3 border border-white/10 flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200">Electric Lime Accent</span>
              <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer bg-transparent" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(
              [
                { field: 'logoUrl', label: 'Header Logo', val: logoUrl, setter: setLogoUrl, isIcon: true },
                { field: 'faviconUrl', label: 'Favicon Icon', val: faviconUrl, setter: setFaviconUrl, isIcon: true },
                { field: 'heroBannerUrl', label: 'Default Hero Image', val: heroBannerUrl, setter: setHeroBannerUrl, isIcon: false },
                { field: 'backgroundImageUrl', label: 'Background Overlay', val: backgroundImageUrl, setter: setBackgroundImageUrl, isIcon: false },
              ] as const
            ).map((asset) => {
              const isBusy = uploadingBrandingAsset === asset.field;
              return (
                <div key={asset.field} className="bg-[#151520] rounded-2xl p-4 border border-white/10 space-y-2 text-center">
                  <p className="text-xs font-bold text-white">{asset.label}</p>
                  {asset.val &&
                    (asset.isIcon ? (
                      <img
                        src={asset.val}
                        alt={asset.label}
                        className="w-14 h-14 mx-auto rounded-xl object-contain bg-[#05050A] p-1 border border-white/15"
                      />
                    ) : (
                      <SmartImage
                        src={asset.val}
                        alt={asset.label}
                        fallbackType="banner"
                        className="w-14 h-14 mx-auto rounded-xl object-cover border border-white/15"
                      />
                    ))}
                  <label
                    className={`block bg-[#0B0B12] border border-white/15 hover:border-[#C8F900] rounded-full py-2 px-3 text-[11px] font-bold text-white ${
                      isBusy ? 'opacity-60 cursor-wait' : 'cursor-pointer'
                    }`}
                  >
                    {isBusy ? 'Uploading...' : 'Upload From Device'}
                    <input
                      type="file"
                      disabled={isBusy}
                      accept={
                        asset.field === 'faviconUrl'
                          ? 'image/jpeg,image/png,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,image/ico,.ico'
                          : 'image/jpeg,image/png,image/webp,image/svg+xml'
                      }
                      onChange={(e) => {
                        const inputEl = e.currentTarget;
                        const f = e.target.files?.[0];
                        window.setTimeout(() => { try { inputEl.value = ''; } catch {} }, 0);
                        if (f) void handleAssetUpload(f, asset.field, asset.setter, asset.label);
                      }}
                      className="hidden"
                    />
                  </label>
                  {asset.val && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAssetClear(asset.field, asset.setter, asset.label)}
                      className="text-[11px] font-semibold text-zinc-400 hover:text-white disabled:opacity-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="space-y-3 pt-2 border-t border-white/10">
            <p className="text-xs font-bold text-white">SEO &amp; OpenGraph Search Metadata</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">SEO Page Title Override (max 120 chars)</label>
                <input
                  type="text"
                  maxLength={120}
                  value={seoMetaTitle}
                  onChange={(e) => setSeoMetaTitle(e.target.value)}
                  placeholder="Zedvevo — Zambian Music, Videos, Podcasts & Creators"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">SEO Keywords (comma-separated)</label>
                <input
                  type="text"
                  maxLength={300}
                  value={seoKeywords}
                  onChange={(e) => setSeoKeywords(e.target.value)}
                  placeholder="Zedvevo, Zambian music, Afro music, Lusaka podcasts, ZedvevoVideos"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">SEO Meta Description (max 320 chars)</label>
              <textarea
                rows={2}
                maxLength={320}
                value={seoMetaDescription}
                onChange={(e) => setSeoMetaDescription(e.target.value)}
                placeholder="Discover Zambian & African music, music videos, podcasts, and creators on Zedvevo."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 resize-none focus:outline-none focus:border-[#C8F900]"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/10">
            <p className="text-xs font-bold text-white">Official Social Media Links</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="url"
                value={socialWebsite}
                onChange={(e) => setSocialWebsite(e.target.value)}
                placeholder="Website (https://zedvevo.xyz)"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <input
                type="url"
                value={socialYoutube}
                onChange={(e) => setSocialYoutube(e.target.value)}
                placeholder="YouTube Channel URL"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <input
                type="url"
                value={socialInstagram}
                onChange={(e) => setSocialInstagram(e.target.value)}
                placeholder="Instagram URL"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <input
                type="url"
                value={socialFacebook}
                onChange={(e) => setSocialFacebook(e.target.value)}
                placeholder="Facebook Page URL"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <input
                type="url"
                value={socialTiktok}
                onChange={(e) => setSocialTiktok(e.target.value)}
                placeholder="TikTok URL"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-[#25D366]" /> WhatsApp Customer Support Floating Button
                </p>
                <p className="text-[11px] text-zinc-400">
                  Configure the official support WhatsApp number and pre-filled customer message. Leave the phone number blank to hide the button.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWhatsappHelpEnabled((v) => !v)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-colors ${
                  whatsappHelpEnabled
                    ? 'bg-[#25D366] text-[#05050A]'
                    : 'bg-white/10 border border-white/15 text-zinc-400'
                }`}
              >
                {whatsappHelpEnabled ? 'BUTTON VISIBLE' : 'BUTTON HIDDEN'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Support WhatsApp Number (international format, e.g. +260...)
                </label>
                <input
                  type="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="+260..."
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Accessible Label</label>
                <input
                  type="text"
                  maxLength={60}
                  value={whatsappHelpLabel}
                  onChange={(e) => setWhatsappHelpLabel(e.target.value)}
                  placeholder="WhatsApp Support"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Default Pre-filled Customer Message</label>
              <textarea
                rows={2}
                maxLength={320}
                value={whatsappHelpMessage}
                onChange={(e) => setWhatsappHelpMessage(e.target.value)}
                placeholder="Hello Zedvevo Support, I need assistance with the Zedvevo platform."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 resize-none focus:outline-none focus:border-[#C8F900]"
              />
            </div>
            {whatsappNumber.replace(/\D/g, '').length >= 7 && (
              <p className="text-[11px] text-emerald-300 font-semibold">
                Live link ready: https://wa.me/{whatsappNumber.replace(/\D/g, '')}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-white">Navigation Labels</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-3">
              {(['home', 'music', 'videos', 'podcasts', 'artists', 'upload', 'library', 'profile'] as const).map((key) => (
                <div key={key}>
                  <label className="text-[11px] text-zinc-400 capitalize block mb-1">{key}</label>
                  <input
                    type="text"
                    value={navLabels[key] || ''}
                    onChange={(e) => setNavLabels((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={brandingSaving}
            className="zed-btn-gold disabled:opacity-60 font-extrabold px-6 py-3 rounded-full text-xs shadow-md transition-colors"
          >
            {brandingSaving ? 'Saving Branding & SEO...' : 'Save Branding, SEO & Appearance'}
          </button>
        </form>
      )}

      {/* HOMEPAGE MANAGER & BANNERS */}
      {tab === 'homepage' && (
        <div className="space-y-6">
          <div className="ios-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-base text-white">Home Views &amp; Hero Slide Banner Visibility</h3>
                <p className="text-xs text-zinc-400">
                  Instantly toggle ON or OFF the Hero Slide Banner and the Home Views displayed directly down below it.
                </p>
              </div>
              <button
                type="button"
                disabled={visibilitySaving}
                onClick={async () => {
                  setVisibilitySaving(true);
                  try {
                    await adminSaveSettings({
                      showHeroBanner: sysShowHeroBanner,
                      showSiteViewsCounter: sysShowSiteViewsCounter,
                      showMostViewedHome: sysShowMostViewedHome,
                    });
                    showSuccess('Homepage visibility toggles updated live.');
                  } catch (err) {
                    showError(err, 'Failed to save homepage visibility toggles.');
                  } finally {
                    setVisibilitySaving(false);
                  }
                }}
                className="zed-btn-gold disabled:opacity-60 text-xs font-extrabold px-4 py-2 rounded-full transition-colors"
              >
                {visibilitySaving ? 'Saving...' : 'Save Visibility Toggles'}
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                {
                  label: 'Hero Slide Banner',
                  desc: 'Top homepage banner carousel',
                  value: sysShowHeroBanner,
                  setter: setSysShowHeroBanner,
                },
                {
                  label: 'Real-Time Site Views Bar',
                  desc: 'Live site views & visitors bar below hero',
                  value: sysShowSiteViewsCounter,
                  setter: setSysShowSiteViewsCounter,
                },
                {
                  label: 'Most Viewed & Most Played',
                  desc: 'Most watched videos & played songs below hero',
                  value: sysShowMostViewedHome,
                  setter: setSysShowMostViewedHome,
                },
              ].map((item) => (
                <div key={item.label} className="p-3.5 rounded-2xl bg-[#151520] border border-white/10 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-white">{item.label}</p>
                    <p className="text-[11px] text-zinc-400 truncate">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => item.setter(!item.value)}
                    className={`px-3.5 py-1 rounded-full text-xs font-extrabold shrink-0 ${
                      item.value ? 'zed-btn-gold' : 'bg-white/10 border border-white/15 text-zinc-400'
                    }`}
                  >
                    {item.value ? 'ON' : 'OFF'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="ios-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-white">Homepage Section Order & Visibility</h3>
              <button
                type="button"
                disabled={layoutSaving}
                onClick={async () => {
                  setLayoutSaving(true);
                  try {
                    await adminSaveSettings({ homepageSections: sections });
                    showSuccess('Homepage section layout saved.');
                  } catch (err) {
                    showError(err, 'Failed to save homepage layout.');
                  } finally {
                    setLayoutSaving(false);
                  }
                }}
                className="zed-btn-gold disabled:opacity-60 text-xs font-extrabold px-4 py-2 rounded-full transition-colors"
              >
                {layoutSaving ? 'Saving...' : 'Save Layout'}
              </button>
            </div>
            <div className="space-y-2">
              {sections.map((sec, idx) => (
                <div key={sec.id} className="bg-[#151520] rounded-2xl p-3 border border-white/10 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={sec.enabled}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, enabled: e.target.checked } : s))
                      )
                    }
                    className="accent-[#C8F900]"
                  />
                  <input
                    type="text"
                    value={sec.title}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s))
                      )
                    }
                    className="flex-1 bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSection(idx, -1)}
                    className="p-1.5 rounded-lg bg-white/10 border border-white/15 text-white disabled:opacity-40"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === sections.length - 1}
                    onClick={() => moveSection(idx, 1)}
                    className="p-1.5 rounded-lg bg-white/10 border border-white/15 text-white disabled:opacity-40"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-6">
            <form onSubmit={handleCreateBanner} className="ios-card p-6 space-y-3">
              <h3 className="font-bold text-base text-white flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#C8F900]" /> Add Hero Banner (Device Image)
              </h3>
              <input
                type="text"
                value={bannerTitle}
                onChange={(e) => setBannerTitle(e.target.value)}
                placeholder="Banner Headline"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                required
              />
              <input
                type="text"
                value={bannerSubtitle}
                onChange={(e) => setBannerSubtitle(e.target.value)}
                placeholder="Subtitle"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={bannerBadge}
                  onChange={(e) => setBannerBadge(e.target.value)}
                  placeholder="Badge Label"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <select
                  value={bannerTarget}
                  onChange={(e) => setBannerTarget(e.target.value as 'home' | 'music' | 'videos' | 'podcasts' | 'feed')}
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                >
                  <option value="home" className="bg-[#151520] text-white">Home</option>
                  <option value="music" className="bg-[#151520] text-white">Music Tab</option>
                  <option value="videos" className="bg-[#151520] text-white">Videos Tab</option>
                  <option value="podcasts" className="bg-[#151520] text-white">Podcasts Tab</option>
                  <option value="feed" className="bg-[#151520] text-white">Feed Tab</option>
                </select>
              </div>
              {bannerPreviewUrl && (
                <div className="rounded-xl overflow-hidden border border-white/15 bg-[#05050A] h-32">
                  <img src={bannerPreviewUrl} alt="Banner preview" className="w-full h-full object-cover" />
                </div>
              )}
              <label className="block bg-[#151520] border border-dashed border-white/20 rounded-xl p-3 text-center text-xs font-bold text-zinc-200 cursor-pointer hover:border-[#C8F900]">
                {bannerFile ? bannerFile.name : 'Select Banner Image From Device'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const inputEl = e.currentTarget;
                    const f = e.target.files?.[0] || null;
                    window.setTimeout(() => { try { inputEl.value = ''; } catch {} }, 0);
                    setBannerFile(f);
                  }}
                  className="hidden"
                />
              </label>
              <button
                type="submit"
                disabled={bannerCreating}
                className="w-full zed-btn-gold disabled:opacity-60 font-extrabold py-2.5 rounded-full text-xs transition-colors"
              >
                {bannerCreating ? 'Publishing Banner...' : 'Publish Banner'}
              </button>
            </form>

            <div className="ios-card p-6 space-y-3">
              <h3 className="font-bold text-base text-white">Active Banners ({heroBanners.length})</h3>
              {heroBanners.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-b border-white/10 last:border-0">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <SmartImage
                      src={b.imageUrl}
                      fallbackSrc={heroStageImg}
                      alt={b.title}
                      fallbackType="banner"
                      className="w-20 h-12 rounded-lg object-cover shrink-0 border border-white/10"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate text-white">{b.title}</p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {b.badge || 'Banner'} · {b.targetTab} · {b.active ? 'Active' : 'Paused'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label className="px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-bold cursor-pointer">
                      {updatingBannerId === b.id ? 'Uploading...' : 'Replace Image'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={updatingBannerId === b.id}
                        onChange={async (e) => {
                          const inputEl = e.currentTarget;
                          const file = e.target.files?.[0];
                          window.setTimeout(() => { try { inputEl.value = ''; } catch {} }, 0);
                          if (!file) return;
                          setUpdatingBannerId(b.id);
                          try {
                            const uploaded = await uploadDeviceFile(file);
                            await adminUpdateHeroBanner(b.id, { imageUrl: uploaded.url });
                            showSuccess(`Updated image for hero banner "${b.title}".`);
                          } catch (err) {
                            showError(err, `Failed to update banner image for "${b.title}".`);
                          } finally {
                            setUpdatingBannerId(null);
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminUpdateHeroBanner(b.id, { active: !b.active });
                          showSuccess(`${b.active ? 'Paused' : 'Activated'} banner "${b.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to toggle banner status.');
                        }
                      }}
                      className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold border ${
                        b.active
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                          : 'bg-white/10 border-white/15 text-zinc-400'
                      }`}
                    >
                      {b.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminDeleteHeroBanner(b.id);
                          showSuccess(`Removed banner "${b.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to delete banner.');
                        }
                      }}
                      className="text-zinc-400 hover:text-rose-400 p-1.5"
                      title="Delete banner"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        </div>
      )}

      {/* MANDATORY ZEDVEVO AUDIO JINGLE & FFmpeg MIXING CENTER */}
      {tab === 'jingle' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-4">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Sliders className="w-5 h-5 text-[#C8F900]" /> Official Zedvevo Jingle Configuration
              </h3>

              <label className="flex items-center gap-2.5 text-xs font-bold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={jingleEnabled}
                  onChange={(e) => setJingleEnabled(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Enable automatic FFmpeg audio jingle mixing on all new uploads
              </label>

              <div className="bg-[#151520] rounded-2xl p-4 border border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white">Active Official Jingle File</p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {jingleUrl ? jingleName || jingleUrl : 'No jingle audio uploaded yet'}
                    </p>
                  </div>
                  {jingleUrl && <CheckCircle2 className="w-5 h-5 text-[#C8F900] shrink-0" />}
                </div>

                {jingleUrl && <audio controls src={jingleUrl} className="w-full h-10" />}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold py-2.5 px-3 rounded-full text-xs text-center cursor-pointer">
                    {jingleBusy ? 'Uploading...' : 'Upload Jingle (MP3/WAV)'}
                    <input
                      type="file"
                      accept="audio/*,.mp3,.mpga,.mp2,.wav,.wave,.bwf,.flac,.m4a,.aac,.ogg,.opus,.amr"
                      onChange={handleUploadJingleFile}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={jingleBusy}
                    onClick={handleGenerateStarterJingle}
                    className="bg-[#D946EF]/20 hover:bg-[#D946EF]/30 border border-[#D946EF]/40 text-[#F0ABFC] font-bold py-2.5 px-3 rounded-full text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Generate Official Jingle
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Placement</label>
                  <select
                    value={jinglePosition}
                    onChange={(e) => setJinglePosition(e.target.value as 'beginning' | 'end' | 'both')}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="beginning" className="bg-[#151520] text-white">Beginning (Intro)</option>
                    <option value="end" className="bg-[#151520] text-white">End (Outro)</option>
                    <option value="both" className="bg-[#151520] text-white">Both (Intro + Outro)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Start Offset (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={jingleOffsetSec}
                    onChange={(e) => setJingleOffsetSec(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">
                    Jingle Volume ({Math.round(Number(jingleVolume) * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={jingleVolume}
                    onChange={(e) => setJingleVolume(e.target.value)}
                    className="w-full accent-[#C8F900] mt-2"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={jingleSaving}
                onClick={async () => {
                  setJingleSaving(true);
                  try {
                    await adminSaveJingleSettings({
                      enabled: jingleEnabled,
                      jingleUrl,
                      jingleName,
                      position: jinglePosition,
                      offsetSec: parseFiniteNumber(jingleOffsetSec, 0, 0, 30),
                      volume: parseFiniteNumber(jingleVolume, 0.72, 0.05, 2),
                    });
                    showSuccess('Jingle configuration saved to Supabase.');
                  } catch (err) {
                    showError(err, 'Failed to save jingle configuration.');
                  } finally {
                    setJingleSaving(false);
                  }
                }}
                className="w-full zed-btn-gold disabled:opacity-60 font-extrabold py-3 rounded-full text-xs transition-colors"
              >
                {jingleSaving ? 'Saving Jingle Settings...' : 'Save Jingle Settings'}
              </button>
            </div>

            <div className="ios-card p-6 space-y-3">
              <h3 className="font-display text-lg font-extrabold text-white">
                Tracks Jingle Status & Reprocessing ({masterTracks.length})
              </h3>
              <p className="text-xs text-zinc-400">
                Reprocess any uploaded track from its clean original master to embed the latest Zedvevo jingle & ID3 tags.
              </p>
              <div className="divide-y divide-white/10 max-h-96 overflow-y-auto pr-1">
                {masterTracks.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{t.title}</p>
                      <p className="text-[11px] text-zinc-400">
                        {t.artistName} ·{' '}
                        <span className={t.jingleApplied ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                          {t.jingleApplied ? 'Branded MP3 Ready' : 'Pending Jingle'}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={reprocessingId === t.id || !jingleUrl}
                      onClick={() => handleReprocessTrack(t)}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 text-[#C8F900] ${reprocessingId === t.id ? 'animate-spin' : ''}`} />
                      {reprocessingId === t.id ? 'Mixing...' : 'Reprocess'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-white">FFmpeg Audio Processing Jobs ({audioProcessingJobs.length})</h4>
              <div className="divide-y divide-white/10 max-h-64 overflow-y-auto">
                {audioProcessingJobs.map((job) => (
                  <div key={job.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{job.trackTitle} — {job.artistName}</p>
                      <p className="text-[11px] text-zinc-400 truncate">{job.message}</p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 border ${
                        job.status === 'completed'
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-white flex items-center gap-1.5">
                <Download className="w-4 h-4 text-[#C8F900]" /> Branded MP3 Download Records ({downloadRecords.length})
              </h4>
              <div className="divide-y divide-white/10 max-h-64 overflow-y-auto">
                {downloadRecords.map((dl) => (
                  <div key={dl.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{dl.trackTitle}</p>
                      <p className="text-[11px] text-zinc-400 truncate">{dl.artistName}</p>
                    </div>
                    <span className="text-[11px] text-[#C8F900] font-semibold shrink-0">Verified Branded MP3</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MUSIC, ALBUMS, PLAYLISTS, VIDEOS & FEED MODERATION */}
      {tab === 'content' && (
        <div className="space-y-4">
          {/* Automatic Thumbnails & Catalog Metadata Migration Panel */}
          <div className="ios-card p-5 space-y-3 border border-[#C8F900]/25 bg-[#11111A]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-[#C8F900]" /> Automatic Thumbnails &amp; SEO Metadata Migration
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Detects missing, broken, or non-standardized covers/thumbnails across all songs &amp; videos, generates 1000×1000, 1280×720, 1200×630 (OG), and 480×270 mobile variants without deleting records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={auditLoading}
                  onClick={() => void loadMediaMigrationAudit()}
                  className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${auditLoading ? 'animate-spin' : ''}`} />
                  {auditLoading ? 'Auditing...' : 'Audit Catalog'}
                </button>
                <button
                  type="button"
                  disabled={migratingMedia}
                  onClick={() => void handleRunMediaMigration('all')}
                  className="px-4 py-2 rounded-full zed-btn-gold disabled:opacity-60 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {migratingMedia ? 'Migrating Thumbnails...' : 'Migrate Existing Catalog'}
                </button>
              </div>
            </div>

            {mediaAudit && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-[#151520] border border-white/10 px-3 py-2">
                  <p className="text-[11px] text-zinc-400">Songs Audited</p>
                  <p className="font-extrabold text-white tabular-nums">{mediaAudit.totalSongs}</p>
                </div>
                <div className="rounded-xl bg-[#151520] border border-white/10 px-3 py-2">
                  <p className="text-[11px] text-zinc-400">Songs Needing Fix/Variants</p>
                  <p className="font-extrabold text-[#C8F900] tabular-nums">
                    {mediaAudit.songsMissingThumb + mediaAudit.songsNeedOptimize} ({mediaAudit.songsMissingThumb} missing)
                  </p>
                </div>
                <div className="rounded-xl bg-[#151520] border border-white/10 px-3 py-2">
                  <p className="text-[11px] text-zinc-400">Videos Audited</p>
                  <p className="font-extrabold text-white tabular-nums">{mediaAudit.totalVideos}</p>
                </div>
                <div className="rounded-xl bg-[#151520] border border-white/10 px-3 py-2">
                  <p className="text-[11px] text-zinc-400">Videos Needing Fix/Variants</p>
                  <p className="font-extrabold text-[#F0ABFC] tabular-nums">
                    {mediaAudit.videosMissingThumb + mediaAudit.videosNeedOptimize} ({mediaAudit.videosMissingThumb} missing)
                  </p>
                </div>
              </div>
            )}

            {migrationSummaryMsg && (
              <p className="text-xs font-semibold text-emerald-200 bg-emerald-500/15 border border-emerald-400/35 rounded-xl px-3.5 py-2">
                {migrationSummaryMsg}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'tracks', label: `Music (${masterTracks.length})` },
                { id: 'editor', label: 'Full Song & Artist Studio' },
                { id: 'albums', label: `Albums (${albums.length})` },
                { id: 'playlists', label: `Playlists (${playlists.length})` },
                { id: 'videos', label: `Videos (${videos.length})` },
                { id: 'feed', label: `Feed Posts (${feedPosts.length})` },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setContentSub(s.id)}
                className={`px-4 py-2 rounded-full text-xs font-bold transition-colors ${
                  contentSub === s.id
                    ? 'zed-btn-gold font-extrabold'
                    : 'bg-[#151520] text-zinc-400 hover:text-white border border-white/10'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {contentSub === 'editor' && (
            <AdminContentManagementSection onSuccess={showSuccess} onError={(msg) => showError(msg, msg)} />
          )}

          {contentSub === 'tracks' && (
            <div className="ios-card p-6 space-y-2">
              {masterTracks.map((t) => (
                <div key={t.id} className="py-3 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 last:border-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <SmartImage
                      src={t.coverUrl}
                      alt={t.imageAlt || t.title}
                      fallbackType="music"
                      variant="thumb"
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/10"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">{t.title}</p>
                      <p className="text-xs text-zinc-400">
                        {t.artistName} · {t.genre} · {formatViewsMetric(t.plays)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAdminEditingMedia({ kind: 'song', track: t });
                        setAdminMediaTitle(t.title);
                        setAdminMediaArtistName(t.artistName || '');
                        setAdminMediaArtistId(t.artistId || '');
                        setAdminMediaFeaturing(t.featuring || '');
                        setAdminMediaProducer(t.producer || '');
                        setAdminMediaAlbum(t.album || '');
                        setAdminMediaGenre(t.genre || 'Music');
                        setAdminMediaReleaseDate(t.releaseDate || '');
                        setAdminMediaDesc(t.description || '');
                        setAdminMediaLyrics(t.lyrics || '');
                        setAdminMediaPublished(t.isPublished !== false);
                        setAdminMediaDownloadPermitted(t.downloadPermitted !== false);
                        setAdminMediaFeatured(Boolean(t.featured));
                        setAdminMediaEditorsPick(Boolean(t.editorsPick));
                        setAdminMediaExclusive(Boolean(t.exclusive));
                        setAdminMediaPlays(String(Math.max(0, Math.floor(Number(t.plays) || 0))));
                        setAdminMediaThumbFile(null);
                        if (adminMediaThumbPreview) URL.revokeObjectURL(adminMediaThumbPreview);
                        setAdminMediaThumbPreview('');
                      }}
                      className="px-3 py-1 rounded-full text-[11px] font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3 text-[#C8F900]" /> Edit Song
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminSetTrackFlags(t.id, { isPublished: !t.isPublished });
                          showSuccess(t.isPublished ? `Hidden "${t.title}".` : `Published "${t.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to update track visibility.');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                        t.isPublished
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      }`}
                    >
                      {t.isPublished ? 'Published' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminSetTrackFlags(t.id, { downloadPermitted: t.downloadPermitted === false });
                          showSuccess(`Updated download setting for "${t.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to update track download setting.');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                        t.downloadPermitted !== false
                          ? 'bg-white/10 border-white/15 text-white'
                          : 'bg-[#0B0B12] border-white/10 text-zinc-500'
                      }`}
                    >
                      {t.downloadPermitted !== false ? 'Download On' : 'Download Off'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminSetTrackFlags(t.id, { featured: !t.featured });
                          showSuccess(t.featured ? `Unfeatured "${t.title}".` : `Featured "${t.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to update featured flag.');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                        t.featured ? 'zed-btn-gold' : 'bg-white/10 text-zinc-400 border border-white/10'
                      }`}
                    >
                      Featured
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminSetTrackFlags(t.id, { exclusive: !t.exclusive });
                          showSuccess(`Updated exclusive flag for "${t.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to update exclusive flag.');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        t.exclusive
                          ? 'bg-[#D946EF]/25 border border-[#D946EF]/45 text-[#F0ABFC]'
                          : 'bg-white/10 text-zinc-400 border border-white/10'
                      }`}
                    >
                      Exclusive
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDeleteTarget({
                          collection: 'musicTracks',
                          id: t.id,
                          title: t.title,
                          subtitle: `${t.artistName} · ${t.genre}`,
                        })
                      }
                      className="p-1.5 text-zinc-400 hover:text-rose-400"
                      title="Permanently Delete Song"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {contentSub === 'albums' && (
            <div className="ios-card p-6 space-y-2">
              {albums.map((a) => (
                <div key={a.id} className="py-3 flex items-center justify-between gap-3 border-b border-white/10 last:border-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <SmartImage src={a.coverUrl} alt={a.title} fallbackType="music" fallbackLabel={a.title} className="w-11 h-11 rounded-xl object-cover border border-white/10" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">{a.title}</p>
                      <p className="text-xs text-zinc-400">{a.artistName} · {a.trackIds.length} songs</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminSetAlbumFeatured(a.id, !a.featured);
                          showSuccess(a.featured ? `Unfeatured album "${a.title}".` : `Featured album "${a.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to update album.');
                        }
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                        a.featured ? 'zed-btn-gold' : 'bg-white/10 text-zinc-300 border border-white/15'
                      }`}
                    >
                      {a.featured ? 'Featured' : 'Feature'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminDeleteContent('albums', a.id);
                          showSuccess(`Deleted album "${a.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to delete album.');
                        }
                      }}
                      className="p-1.5 text-zinc-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {contentSub === 'playlists' && (
            <div className="ios-card p-6 space-y-2">
              {playlists.map((pl) => (
                <div key={pl.id} className="py-3 flex items-center justify-between gap-3 border-b border-white/10 last:border-0">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{pl.title}</p>
                    <p className="text-xs text-zinc-400">By {pl.ownerName} · {pl.trackIds.length} songs</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminSetPlaylistEditorial(pl.id, !pl.isEditorial);
                          showSuccess(`Updated editorial status for "${pl.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to update playlist.');
                        }
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                        pl.isEditorial ? 'zed-btn-gold' : 'bg-white/10 text-zinc-300 border border-white/15'
                      }`}
                    >
                      {pl.isEditorial ? 'Recommended' : 'Set Recommended'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminDeleteContent('playlists', pl.id);
                          showSuccess(`Deleted playlist "${pl.title}".`);
                        } catch (err) {
                          showError(err, 'Failed to delete playlist.');
                        }
                      }}
                      className="p-1.5 text-zinc-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {contentSub === 'videos' && (
            <div className="ios-card p-6 space-y-2">
              {videos.map((v) => {
                const isExpanded = expandedVideoCommentsId === v.id;
                const vComments = videoCommentsMap[v.id] || [];
                return (
                  <div key={v.id} className="py-3 border-b border-white/10 last:border-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <SmartImage src={v.thumbnailUrl} alt={v.title} youtubeId={v.youtubeId} fallbackType="video" className="w-16 h-10 rounded-lg object-cover border border-white/10" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{v.title}</p>
                          <p className="text-xs text-zinc-400">{v.artistName} · {formatViewsMetric(v.views)} · {v.commentsCount || 0} comments</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdminEditingMedia({ kind: 'video', video: v });
                            setAdminMediaTitle(v.title);
                            setAdminMediaDesc(v.description || '');
                            setAdminMediaArtistName(v.artistName || '');
                            setAdminMediaChannelName(v.channelName || 'Zedvevo Videos');
                            setAdminMediaCategory(v.category || 'music');
                            setAdminMediaPublished(v.isPublished !== false);
                            setAdminMediaFeatured(Boolean(v.featured));
                            setAdminMediaRecommended(Boolean(v.recommended));
                            setAdminMediaDownloadPermitted(v.downloadPermitted !== false);
                            setAdminMediaThumbFile(null);
                          }}
                          className="px-3 py-1 rounded-full text-[11px] font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3 text-[#C8F900]" /> Edit Video
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (isExpanded) {
                              setExpandedVideoCommentsId(null);
                              return;
                            }
                            try {
                              setExpandedVideoCommentsId(v.id);
                              const rows = await fetchVideoComments(v.id);
                              setVideoCommentsMap((prev) => ({ ...prev, [v.id]: rows }));
                            } catch (err) {
                              showError(err, 'Failed to load video comments.');
                            }
                          }}
                          className="px-3 py-1 rounded-full text-[11px] font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white inline-flex items-center gap-1"
                        >
                          <MessageSquare className="w-3 h-3 text-[#C8F900]" /> {isExpanded ? 'Hide Comments' : 'Comments'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminSetVideoFlags(v.id, { featured: !v.featured });
                              showSuccess(v.featured ? `Unfeatured video "${v.title}".` : `Featured video "${v.title}".`);
                            } catch (err) {
                              showError(err, 'Failed to update video featured status.');
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
                            v.featured ? 'zed-btn-gold' : 'bg-white/10 text-zinc-400 border border-white/10'
                          }`}
                        >
                          Featured
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminSetVideoFlags(v.id, { recommended: !v.recommended });
                              showSuccess(`Updated recommendation flag for "${v.title}".`);
                            } catch (err) {
                              showError(err, 'Failed to update video recommendation.');
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            v.recommended
                              ? 'bg-[#D946EF]/25 border border-[#D946EF]/45 text-[#F0ABFC]'
                              : 'bg-white/10 text-zinc-400 border border-white/10'
                          }`}
                        >
                          Recommended
                        </button>
                        {v.sourceType === 'device' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await adminSetVideoFlags(v.id, { downloadPermitted: v.downloadPermitted === false });
                                showSuccess(`Updated download permission for "${v.title}".`);
                              } catch (err) {
                                showError(err, 'Failed to update download permission.');
                              }
                            }}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                              v.downloadPermitted !== false
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                                : 'bg-white/10 border-white/10 text-zinc-400'
                            }`}
                          >
                            {v.downloadPermitted !== false ? 'Download ON' : 'Stream Only'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminDeleteContent('videos', v.id);
                              showSuccess(`Deleted video "${v.title}".`);
                            } catch (err) {
                              showError(err, 'Failed to delete video.');
                            }
                          }}
                          className="p-1.5 text-zinc-400 hover:text-rose-400"
                          title="Delete Video"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="bg-[#151520] rounded-2xl p-3 space-y-2 border border-white/10">
                        {vComments.length === 0 ? (
                          <p className="text-xs text-zinc-400">No comments on this video.</p>
                        ) : (
                          vComments.map((c) => (
                            <div key={c.id} className="flex items-start justify-between gap-2 bg-[#0B0B12] rounded-xl p-2.5 border border-white/10">
                              <div className="min-w-0">
                                <p className="text-[11px] font-bold text-[#C8F900]">{c.userName}</p>
                                <p className="text-xs text-zinc-200 break-words">{c.content}</p>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminDeleteVideoComment(v.id, c.id);
                                    setVideoCommentsMap((prev) => ({
                                      ...prev,
                                      [v.id]: (prev[v.id] || []).filter((item) => item.id !== c.id),
                                    }));
                                    showSuccess('Video comment removed.');
                                  } catch (err) {
                                    showError(err, 'Failed to remove video comment.');
                                  }
                                }}
                                className="p-1 text-zinc-400 hover:text-rose-400 shrink-0"
                                title="Delete Comment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {contentSub === 'feed' && (
            <div className="ios-card p-6 space-y-2">
              {feedPosts.length === 0 ? (
                <p className="text-xs text-zinc-400">No community feed posts published yet.</p>
              ) : (
                feedPosts.map((post) => {
                  const isExpanded = expandedPostCommentsId === post.id;
                  const pComments = postCommentsMap[post.id] || [];
                  return (
                    <div key={post.id} className="py-3 border-b border-white/10 last:border-0 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white">
                            {post.userName} · <span className="capitalize text-[#C8F900]">{post.userRole}</span>
                          </p>
                          <p className="text-sm text-zinc-200 line-clamp-2 mt-0.5">{post.content || '(Media post)'}</p>
                          <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                            {post.likes} likes · {post.commentsCount} comments · {post.mediaType}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              if (isExpanded) {
                                setExpandedPostCommentsId(null);
                                return;
                              }
                              try {
                                setExpandedPostCommentsId(post.id);
                                const rows = await fetchPostComments(post.id);
                                setPostCommentsMap((prev) => ({ ...prev, [post.id]: rows }));
                              } catch (err) {
                                showError(err, 'Failed to load post comments.');
                              }
                            }}
                            className="px-3 py-1 rounded-full text-[11px] font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white inline-flex items-center gap-1"
                          >
                            <MessageSquare className="w-3 h-3 text-[#C8F900]" /> {isExpanded ? 'Hide Comments' : 'Comments'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await adminDeleteContent('feedPosts', post.id);
                                showSuccess('Feed post deleted.');
                              } catch (err) {
                                showError(err, 'Failed to delete feed post.');
                              }
                            }}
                            className="p-1.5 text-zinc-400 hover:text-rose-400"
                            title="Delete Feed Post"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="bg-[#151520] rounded-2xl p-3 space-y-2 border border-white/10">
                          {pComments.length === 0 ? (
                            <p className="text-xs text-zinc-400">No comments on this post.</p>
                          ) : (
                            pComments.map((c) => (
                              <div key={c.id} className="flex items-start justify-between gap-2 bg-[#0B0B12] rounded-xl p-2.5 border border-white/10">
                                <div className="min-w-0">
                                  <p className="text-[11px] font-bold text-[#C8F900]">{c.userName}</p>
                                  <p className="text-xs text-zinc-200 break-words">{c.content}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await adminDeleteFeedComment(post.id, c.id);
                                      setPostCommentsMap((prev) => ({
                                        ...prev,
                                        [post.id]: (prev[post.id] || []).filter((item) => item.id !== c.id),
                                      }));
                                      showSuccess('Feed comment removed.');
                                    } catch (err) {
                                      showError(err, 'Failed to remove feed comment.');
                                    }
                                  }}
                                  className="p-1 text-zinc-400 hover:text-rose-400 shrink-0"
                                  title="Delete Comment"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* MODERATION & REPORTS QUEUE */}
      {tab === 'reports' && (
        <div className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                <Flag className="w-4 h-4 text-[#C8F900]" /> Content Reports &amp; Safety Moderation ({reports.length})
              </h3>
              <p className="text-xs text-zinc-400">
                Review community-reported songs, videos, posts, comments, or profiles and take immediate action.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['open', 'reviewing', 'resolved', 'dismissed', 'all'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setReportFilter(st)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold capitalize transition-colors ${
                    reportFilter === st
                      ? 'zed-btn-gold font-extrabold'
                      : 'bg-[#151520] text-zinc-400 hover:text-white border border-white/10'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-white/10">
            {reports
              .filter((r) => reportFilter === 'all' || r.status === reportFilter)
              .map((rep) => (
                <div key={rep.id} className="py-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">
                        [{rep.targetType.toUpperCase()}] {rep.targetTitle || rep.targetId}
                      </p>
                      <p className="text-xs text-zinc-400">
                        Reported by <strong className="text-zinc-200">{rep.reporterName}</strong> · Reason: <strong className="text-[#C8F900]">{rep.reason}</strong>
                      </p>
                      {rep.details && <p className="text-xs text-zinc-300 mt-1">{rep.details}</p>}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold capitalize shrink-0 border ${
                        rep.status === 'resolved'
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                          : rep.status === 'dismissed'
                            ? 'bg-white/10 border-white/15 text-zinc-400'
                            : rep.status === 'reviewing'
                              ? 'bg-[#D946EF]/15 border-[#D946EF]/35 text-[#F0ABFC]'
                              : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      }`}
                    >
                      {rep.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={reportNotes[rep.id] ?? rep.moderatorNotes ?? ''}
                      onChange={(e) => setReportNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                      placeholder="Moderator note (optional)..."
                      className="flex-1 min-w-[200px] bg-[#151520] border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminResolveReport(rep.id, 'reviewing', reportNotes[rep.id]);
                          showSuccess('Report marked reviewing.');
                        } catch (err) {
                          showError(err, 'Failed to update report status.');
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold"
                    >
                      Reviewing
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminResolveReport(rep.id, 'resolved', reportNotes[rep.id]);
                          showSuccess('Report marked resolved.');
                        } catch (err) {
                          showError(err, 'Failed to resolve report.');
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-full zed-btn-gold text-xs font-extrabold"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await adminResolveReport(rep.id, 'dismissed', reportNotes[rep.id]);
                          showSuccess('Report dismissed.');
                        } catch (err) {
                          showError(err, 'Failed to dismiss report.');
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[#151520] text-zinc-300 hover:text-white text-xs font-bold border border-white/15"
                    >
                      Dismiss
                    </button>
                    {(rep.targetType === 'song' || rep.targetType === 'video' || rep.targetType === 'post') && (
                      <button
                        type="button"
                        onClick={() => {
                          const col =
                            rep.targetType === 'song'
                              ? 'musicTracks'
                              : rep.targetType === 'video'
                                ? 'videos'
                                : 'feedPosts';
                          setConfirmDeleteTarget({
                            collection: col,
                            id: rep.targetId,
                            title: rep.targetTitle || rep.targetId,
                            subtitle: `Reported ${rep.targetType}`,
                            reportId: rep.id,
                          });
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove Content
                      </button>
                    )}
                  </div>
                </div>
              ))}
            {reports.filter((r) => reportFilter === 'all' || r.status === reportFilter).length === 0 && (
              <p className="py-8 text-center text-xs text-zinc-500">
                No reports matching the selected filter.
              </p>
            )}
          </div>
        </div>
      )}

      {/* USERS, ARTISTS & CREATORS MANAGEMENT */}
      {tab === 'users' && (() => {
        const mergedMap = new Map<
          string,
          {
            uid: string;
            displayName: string;
            email: string;
            role: AccountRole;
            verified: boolean;
            featured: boolean;
            suspended: boolean;
            followersCount: number;
            avatarUrl?: string;
            genre?: string;
            city?: string;
            youtubeChannelUrl?: string;
            youtubeChannelId?: string;
            hasPublicProfile: boolean;
            hasUserDoc: boolean;
          }
        >();

        profiles.forEach((p) => {
          mergedMap.set(p.uid, {
            uid: p.uid,
            displayName: p.displayName || 'Zedvevo Member',
            email: p.contactEmail || '',
            role: p.role || 'listener',
            verified: Boolean(p.verified),
            featured: Boolean(p.featured),
            suspended: false,
            followersCount: p.followersCount || 0,
            avatarUrl: p.avatarUrl,
            genre: p.genre,
            city: p.city,
            youtubeChannelUrl: p.youtubeChannelUrl || p.socialLinks?.youtube || '',
            youtubeChannelId: p.youtubeChannelId || '',
            hasPublicProfile: true,
            hasUserDoc: false,
          });
        });

        allUsers.forEach((u) => {
          const existing = mergedMap.get(u.uid);
          if (existing) {
            mergedMap.set(u.uid, {
              ...existing,
              displayName: existing.displayName || u.displayName || u.email || 'Zedvevo Member',
              email: u.email || existing.email,
              role: u.role || existing.role,
              suspended: Boolean(u.suspended),
              hasUserDoc: true,
            });
          } else {
            mergedMap.set(u.uid, {
              uid: u.uid,
              displayName: u.displayName || u.email?.split('@')[0] || 'Zedvevo Member',
              email: u.email || '',
              role: u.role || 'listener',
              verified: false,
              featured: false,
              suspended: Boolean(u.suspended),
              followersCount: 0,
              hasPublicProfile: false,
              hasUserDoc: true,
            });
          }
        });

        artistProfiles.forEach((a) => {
          const existing = mergedMap.get(a.uid);
          if (existing) {
            mergedMap.set(a.uid, {
              ...existing,
              displayName: existing.displayName || a.artistName || 'Zedvevo Artist',
              verified: existing.verified || Boolean(a.verified),
              followersCount: Math.max(existing.followersCount, a.followersCount || 0),
              avatarUrl: existing.avatarUrl || a.avatarUrl,
              genre: existing.genre || a.genre,
              city: existing.city || a.city,
              youtubeChannelUrl: existing.youtubeChannelUrl || a.youtubeChannelUrl || a.socialLinks?.youtube || '',
              youtubeChannelId: existing.youtubeChannelId || a.youtubeChannelId || '',
            });
          } else {
            mergedMap.set(a.uid, {
              uid: a.uid,
              displayName: a.artistName || 'Zedvevo Artist',
              email: '',
              role: 'artist',
              verified: Boolean(a.verified),
              featured: false,
              suspended: false,
              followersCount: a.followersCount || 0,
              avatarUrl: a.avatarUrl,
              genre: a.genre,
              city: a.city,
              youtubeChannelUrl: a.youtubeChannelUrl || a.socialLinks?.youtube || '',
              youtubeChannelId: a.youtubeChannelId || '',
              hasPublicProfile: false,
              hasUserDoc: false,
            });
          }
        });

        const directoryUsers = Array.from(mergedMap.values()).sort((a, b) =>
          a.displayName.localeCompare(b.displayName)
        );

        const artistCount = directoryUsers.filter((p) => p.role === 'artist').length;
        const verifiedArtistCount = directoryUsers.filter((p) => p.role === 'artist' && p.verified).length;
        const creatorCount = directoryUsers.filter((p) => p.role === 'creator').length;
        const labelCount = directoryUsers.filter((p) => p.role === 'label').length;
        const influencerCount = directoryUsers.filter((p) => p.role === 'influencer').length;
        const listenerCount = directoryUsers.filter((p) => p.role === 'listener').length;

        const filteredDirectory = directoryUsers.filter((p) => {
          if (userRoleFilter !== 'all' && p.role !== userRoleFilter) return false;
          const q = userSearch.trim().toLowerCase();
          if (!q) return true;
          return (
            p.displayName.toLowerCase().includes(q) ||
            p.role.toLowerCase().includes(q) ||
            (p.genre || '').toLowerCase().includes(q) ||
            (p.city || '').toLowerCase().includes(q) ||
            p.email.toLowerCase().includes(q) ||
            p.uid.toLowerCase().includes(q)
          );
        });

        return (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="ios-card p-4">
              <p className="text-[11px] font-bold text-zinc-400">Total Registered</p>
              <p className="text-2xl font-extrabold text-white tabular-nums">{directoryUsers.length}</p>
            </div>
            <div className="ios-card p-4">
              <p className="text-[11px] font-bold text-zinc-400">Artists ({verifiedArtistCount} Verified)</p>
              <p className="text-2xl font-extrabold text-white tabular-nums">{artistCount}</p>
            </div>
            <div className="ios-card p-4">
              <p className="text-[11px] font-bold text-zinc-400">Content Creators</p>
              <p className="text-2xl font-extrabold text-[#C8F900] tabular-nums">{creatorCount}</p>
            </div>
            <div className="ios-card p-4">
              <p className="text-[11px] font-bold text-zinc-400">Record Labels</p>
              <p className="text-2xl font-extrabold text-[#F0ABFC] tabular-nums">{labelCount}</p>
            </div>
            <div className="ios-card p-4">
              <p className="text-[11px] font-bold text-zinc-400">Listeners &amp; Fans</p>
              <p className="text-2xl font-extrabold text-zinc-300 tabular-nums">{listenerCount}</p>
            </div>
          </div>

          <div className="ios-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-base text-white">
                  Registered Accounts, Artists, Creators &amp; Labels ({filteredDirectory.length})
                </h3>
                <p className="text-xs text-zinc-400">
                  Every registered Zedvevo account across private user records and creator profiles — assign roles, verify, feature, or suspend directly.
                </p>
              </div>
              <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-full px-3.5 py-2 w-full sm:w-72">
                <Search className="w-4 h-4 text-zinc-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email, uid, genre, city..."
                  className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${directoryUsers.length})` },
                  { id: 'artist', label: `Artists (${artistCount})` },
                  { id: 'creator', label: `Creators (${creatorCount})` },
                  { id: 'label', label: `Record Labels (${labelCount})` },
                  { id: 'influencer', label: `Influencers (${influencerCount})` },
                  { id: 'listener', label: `Listeners (${listenerCount})` },
                ] as const
              ).map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setUserRoleFilter(rf.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                    userRoleFilter === rf.id
                      ? 'zed-btn-gold font-extrabold'
                      : 'bg-[#151520] text-zinc-400 hover:text-white border border-white/10'
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>

            {filteredDirectory.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500">No matching users found.</p>
            ) : (
              filteredDirectory.map((p) => {
                const userSongs = masterTracks.filter((t) => t.artistId === p.uid);
                const userVideos = videos.filter((v) => v.artistId === p.uid);
                const userPlays = userSongs.reduce((s, t) => s + (t.plays || 0), 0);
                const userViews = userVideos.reduce((s, v) => v.views ? s + v.views : s, 0);
                return (
                  <div key={p.uid} className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-white/10 last:border-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <SmartImage
                        src={p.avatarUrl}
                        fallbackSrc={
                          userSongs.find((t) => t.coverUrl)?.coverUrl ||
                          albums.find((a) => a.artistId === p.uid && a.coverUrl)?.coverUrl ||
                          undefined
                        }
                        alt={p.displayName}
                        fallbackType="avatar"
                        fallbackLabel={p.displayName}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 border border-white/10"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white flex items-center gap-1.5 truncate">
                          <span className="truncate">{p.displayName}</span>
                          {p.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                          {p.featured && (
                            <span className="px-1.5 py-0.5 rounded bg-[#C8F900]/15 border border-[#C8F900]/30 text-[#C8F900] text-[10px] font-bold">
                              Featured
                            </span>
                          )}
                          {!p.hasPublicProfile && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-400/35 text-[10px] font-bold">
                              Profile Incomplete
                            </span>
                          )}
                          {p.youtubeChannelUrl && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-200 border border-rose-400/35 text-[10px] font-bold inline-flex items-center gap-1">
                              <Youtube className="w-3 h-3" /> YT Linked
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">
                          {p.email || `UID: ${p.uid}`}
                          {p.genre ? ` · ${p.genre}` : ''}
                          {p.city ? ` · ${p.city}` : ''}
                          {p.suspended ? ' · Suspended' : ''}
                        </p>
                        <p className="text-[11px] text-[#C8F900] font-semibold tabular-nums mt-0.5">
                          {formatFollowersMetric(p.followersCount)} · {userSongs.length} songs ({formatViewsMetric(userPlays)}) · {userVideos.length} videos ({formatViewsMetric(userViews)})
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const fullPub = profiles.find((pr) => pr.uid === p.uid);
                          const fullUser = allUsers.find((u) => u.uid === p.uid);
                          setYtPreviewError('');
                          setYtPreviewResult(null);
                          setEditingUserModal({
                            uid: p.uid,
                            displayName: p.displayName,
                            username: fullPub?.username || '',
                            email: p.email,
                            role: p.role,
                            genre: fullPub?.genre || p.genre || '',
                            city: fullPub?.city || p.city || '',
                            country: fullPub?.country || 'Zambia',
                            bio: fullPub?.bio || '',
                            followersCount: Math.max(0, Math.floor(Number(fullPub?.followersCount ?? p.followersCount ?? 0) || 0)),
                            verified: p.verified,
                            featured: p.featured,
                            isSubscribed: Boolean(fullUser?.isSubscribed),
                            suspended: p.suspended,
                            propagateArtistName: p.role !== 'listener',
                            youtubeChannelUrl:
                              fullPub?.youtubeChannelUrl ||
                              fullPub?.socialLinks?.youtube ||
                              p.youtubeChannelUrl ||
                              '',
                            youtubeChannelId: fullPub?.youtubeChannelId || p.youtubeChannelId || '',
                          });
                        }}
                        className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[#C8F900]" /> {p.youtubeChannelUrl ? 'Edit / YT Link' : 'Edit Account'}
                      </button>
                      <select
                        value={p.role}
                        onChange={async (e) => {
                          const nextRole = e.target.value as AccountRole;
                          try {
                            await adminSetUserRole(p.uid, nextRole);
                            showSuccess(`Updated role for ${p.displayName} to ${nextRole}.`);
                          } catch (err) {
                            showError(err, `Failed to update role for ${p.displayName}.`);
                          }
                        }}
                        className="bg-[#151520] border border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                      >
                        <option value="listener" className="bg-[#151520] text-white">Music Listener / Fan</option>
                        <option value="artist" className="bg-[#151520] text-white">Artist</option>
                        <option value="creator" className="bg-[#151520] text-white">Content Creator</option>
                        <option value="label" className="bg-[#151520] text-white">Record Label</option>
                        <option value="influencer" className="bg-[#151520] text-white">Influencer</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminVerifyArtist(p.uid, !p.verified);
                            showSuccess(p.verified ? `Removed verification from ${p.displayName}.` : `Verified ${p.displayName}.`);
                          } catch (err) {
                            showError(err, 'Failed to update verification status.');
                          }
                        }}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1 ${
                          p.verified ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200' : 'bg-[#151520] border border-white/15 text-zinc-300 hover:text-white'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> {p.verified ? 'Verified' : 'Verify'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminSetProfileFeatured(p.uid, !p.featured);
                            showSuccess(p.featured ? `Removed ${p.displayName} from featured.` : `Featured ${p.displayName}.`);
                          } catch (err) {
                            showError(err, 'Failed to update featured status.');
                          }
                        }}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1 ${
                          p.featured ? 'zed-btn-gold font-extrabold' : 'bg-[#151520] border border-white/15 text-zinc-300 hover:text-white'
                        }`}
                      >
                        <Star className="w-3.5 h-3.5" /> {p.featured ? 'Featured' : 'Feature'}
                      </button>
                      <label className="px-3 py-1.5 rounded-full text-xs font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white inline-flex items-center gap-1 cursor-pointer">
                        <ImageIcon className="w-3.5 h-3.5 text-[#C8F900]" />
                        {updatingUserPhotoUid === p.uid ? 'Uploading...' : 'Upload Photo'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={updatingUserPhotoUid === p.uid}
                          onChange={async (e) => {
                            const inputEl = e.currentTarget;
                            const file = e.target.files?.[0];
                            window.setTimeout(() => { try { inputEl.value = ''; } catch {} }, 0);
                            if (!file) return;
                            setUpdatingUserPhotoUid(p.uid);
                            try {
                              const uploaded = await uploadDeviceFile(file);
                              await adminUpdateProfileMedia(p.uid, { avatarUrl: uploaded.url });
                              showSuccess(`Updated profile photo for ${p.displayName}.`);
                            } catch (err) {
                              showError(err, `Failed to upload photo for ${p.displayName}.`);
                            } finally {
                              setUpdatingUserPhotoUid(null);
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminSetUserSuspended(p.uid, !p.suspended);
                            showSuccess(p.suspended ? `Unsuspended ${p.displayName}.` : `Suspended ${p.displayName}.`);
                          } catch (err) {
                            showError(err, 'Failed to update user suspension status.');
                          }
                        }}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1 ${
                          p.suspended ? 'bg-amber-500/20 border border-amber-400/40 text-amber-200' : 'bg-[#151520] border border-white/15 text-zinc-400 hover:text-white'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" /> {p.suspended ? 'Unsuspend' : 'Suspend'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <AdminMembershipAndPushSection
            users={directoryUsers.map((u) => ({
              uid: u.uid,
              displayName: u.displayName,
              email: u.email,
              role: u.role,
            }))}
            onSetUserRole={adminSetUserRole}
            onNotify={(type, msg) => {
              if (type === 'success') showSuccess(msg);
              else showError(new Error(msg), msg);
            }}
          />

          <div className="ios-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-base text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#C8F900]" /> Administrator Access Management ({adminsList.length + SUPER_ADMIN_EMAILS.size})
                </h3>
                <p className="text-xs text-zinc-400">
                  Primary super-admin accounts are preserved permanently. Grant or revoke additional delegated admin accounts below.
                </p>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAdminAccessSaving(true);
                try {
                  await adminGrantAdminAccess(newAdminUid, newAdminEmail);
                  setNewAdminUid('');
                  setNewAdminEmail('');
                  showSuccess('Administrator access granted and synced to Supabase.');
                } catch (err) {
                  showError(err, 'Failed to grant administrator access.');
                } finally {
                  setAdminAccessSaving(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              <input
                type="text"
                required
                value={newAdminUid}
                onChange={(e) => setNewAdminUid(e.target.value)}
                placeholder="User UID"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <input
                type="email"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="Administrator Email"
                className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <button
                type="submit"
                disabled={adminAccessSaving}
                className="zed-btn-gold disabled:opacity-60 font-extrabold px-4 py-2 rounded-full text-xs"
              >
                {adminAccessSaving ? 'Granting...' : 'Grant Admin Access'}
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              {Array.from(SUPER_ADMIN_EMAILS).map((email) => (
                <div key={email} className="p-3 rounded-xl bg-[#D946EF]/15 border border-[#D946EF]/35 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white truncate">{email}</span>
                  <span className="px-2.5 py-0.5 rounded-full zed-btn-gold text-[10px] font-extrabold shrink-0">
                    Super Admin
                  </span>
                </div>
              ))}
              {adminsList.map((adm) => {
                const isSuper = adm.email ? SUPER_ADMIN_EMAILS.has(adm.email.toLowerCase()) : false;
                return (
                  <div key={adm.uid} className="p-3 rounded-xl bg-[#151520] border border-white/10 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{adm.email || adm.uid}</p>
                      <p className="text-[11px] font-mono text-zinc-400 truncate">UID: {adm.uid}</p>
                    </div>
                    {!isSuper && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminRevokeAdminAccess(adm.uid);
                            showSuccess(`Revoked admin access for ${adm.email || adm.uid}.`);
                          } catch (err) {
                            showError(err, 'Failed to revoke administrator access.');
                          }
                        }}
                        className="px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 font-bold text-[11px] shrink-0"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        );
      })()}

      {/* UPLOAD PAYMENTS & LIPILA RECONCILIATION */}
      {tab === 'finance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Verified Upload Payments</span>
              <h4 className="text-2xl font-extrabold text-emerald-300 mt-1 tabular-nums">
                {lipilaSummary ? lipilaSummary.successful : uploadPayments.filter((p) => p.status === 'paid').length}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Verified Upload Revenue</span>
              <h4 className="text-2xl font-extrabold text-[#C8F900] mt-1 tabular-nums">
                K{(lipilaTransactions.length > 0
                  ? lipilaTransactions
                      .filter((t) => t.status === 'paid')
                      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
                  : uploadPayments
                      .filter((p) => p.status === 'paid')
                      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
                ).toLocaleString()} ZMW
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Pending / Failed</span>
              <h4 className="text-2xl font-extrabold text-rose-300 mt-1 tabular-nums">
                {lipilaSummary
                  ? lipilaSummary.pending + lipilaSummary.failed + lipilaSummary.cancelled
                  : uploadPayments.filter((p) => p.status !== 'paid').length}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Gateway Webhooks</span>
              <h4 className="text-2xl font-extrabold text-[#F0ABFC] mt-1 tabular-nums">
                {lipilaWebhooks.length}
              </h4>
            </div>
          </div>

          {/* Payment & Upload Workflow Status Buckets */}
          {(() => {
            const counts = lipilaSummary || {
              successful: lipilaTransactions.filter((t) => t.status === 'paid').length,
              failed: lipilaTransactions.filter((t) => ['failed', 'insufficient_funds', 'declined', 'timeout'].includes(t.status)).length,
              cancelled: lipilaTransactions.filter((t) => t.status === 'cancelled').length,
              pending: lipilaTransactions.filter((t) => t.status === 'pending').length,
              awaitingProcessing: lipilaTransactions.filter((t) => t.status === 'paid' && !t.consumedByMedia && !t.mediaProcessingFailed && t.workflowStatus !== 'UPLOAD_COMPLETED').length,
              completedUploads: lipilaTransactions.filter((t) => t.workflowStatus === 'UPLOAD_COMPLETED').length,
              failedUploads: lipilaTransactions.filter((t) => t.status === 'paid' && (t.mediaProcessingFailed || t.workflowStatus === 'UPLOAD_FAILED')).length,
            };
            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {[
                  { id: 'paid', label: 'Successful Payments', val: counts.successful, cls: 'text-emerald-200 border-emerald-400/35 bg-emerald-500/15' },
                  { id: 'failed_any', label: 'Failed Payments', val: counts.failed, cls: 'text-rose-200 border-rose-400/35 bg-rose-500/15' },
                  { id: 'cancelled', label: 'Cancelled Payments', val: counts.cancelled, cls: 'text-rose-200 border-rose-400/30 bg-rose-500/10' },
                  { id: 'pending', label: 'Pending Payments', val: counts.pending, cls: 'text-[#F0ABFC] border-[#D946EF]/35 bg-[#D946EF]/15' },
                  { id: 'awaiting_processing', label: 'Paid Awaiting Upload', val: counts.awaitingProcessing, cls: 'text-amber-200 border-amber-400/35 bg-amber-500/15' },
                  { id: 'upload_completed', label: 'Completed Uploads', val: counts.completedUploads, cls: 'text-[#C8F900] border-[#C8F900]/35 bg-[#C8F900]/15' },
                  { id: 'upload_failed', label: 'Failed Uploads', val: counts.failedUploads, cls: 'text-orange-200 border-orange-400/35 bg-orange-500/15' },
                ].map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setPaymentStatusFilter(card.id)}
                    className={`rounded-2xl border p-3 text-left transition-all hover:brightness-110 ${card.cls} ${
                      paymentStatusFilter === card.id ? 'ring-2 ring-[#C8F900]' : ''
                    }`}
                  >
                    <p className="text-[10px] font-bold leading-tight">{card.label}</p>
                    <p className="text-xl font-extrabold mt-1 tabular-nums">{card.val}</p>
                  </button>
                ))}
              </div>
            );
          })()}

          {/* Filter & Search Bar */}
          <div className="ios-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-[#C8F900]" /> Mobile Money Payments &amp; Lipila Ledger
                </h3>
                <p className="text-xs text-zinc-400">
                  Monitor real Lipila Mobile Money payments (MTN, Airtel, Zamtel), upload workflows, and reconcile live.
                </p>
              </div>
              <button
                type="button"
                disabled={ledgerLoading}
                onClick={() => void loadLipilaLedger()}
                className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold px-4 py-2 rounded-full text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${ledgerLoading ? 'animate-spin' : ''}`} />
                Refresh Lipila Ledger
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex items-center gap-2 flex-1 bg-[#151520] border border-white/15 rounded-full px-3.5 py-2">
                <Search className="w-4 h-4 text-zinc-400" />
                <input
                  type="text"
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  placeholder="Search reference ID, phone number, email, or upload title..."
                  className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'paid', label: 'Successful' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'failed_any', label: 'Failed' },
                  { id: 'cancelled', label: 'Cancelled' },
                  { id: 'awaiting_processing', label: 'Awaiting Processing' },
                  { id: 'upload_completed', label: 'Completed Uploads' },
                  { id: 'upload_failed', label: 'Failed Uploads' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPaymentStatusFilter(f.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold ${
                      paymentStatusFilter === f.id
                        ? 'zed-btn-gold font-extrabold'
                        : 'bg-[#151520] text-zinc-400 hover:text-white border border-white/10'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
              {/* Server Lipila Ledger */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-zinc-400">
                  Live Server Payment Transactions ({lipilaTransactions.length})
                </h4>
                <div className="divide-y divide-white/10 max-h-96 overflow-y-auto bg-[#0B0B12] border border-white/10 rounded-2xl px-3">
                  {lipilaTransactions
                    .filter((tx) => {
                      const wf =
                        tx.workflowStatus ||
                        (tx.status === 'paid'
                          ? tx.consumedByMedia && !tx.mediaProcessingFailed
                            ? 'UPLOAD_COMPLETED'
                            : tx.mediaProcessingFailed
                              ? 'UPLOAD_FAILED'
                              : 'PAYMENT_SUCCESSFUL'
                          : tx.status === 'pending'
                            ? 'PENDING_PAYMENT'
                            : 'PAYMENT_FAILED');
                      if (paymentStatusFilter !== 'all') {
                        if (paymentStatusFilter === 'failed_any') {
                          if (!['failed', 'insufficient_funds', 'declined', 'timeout'].includes(tx.status)) return false;
                        } else if (paymentStatusFilter === 'cancelled') {
                          if (tx.status !== 'cancelled') return false;
                        } else if (paymentStatusFilter === 'awaiting_processing') {
                          if (!(tx.status === 'paid' && !tx.consumedByMedia && !tx.mediaProcessingFailed && wf !== 'UPLOAD_COMPLETED')) return false;
                        } else if (paymentStatusFilter === 'upload_completed') {
                          if (wf !== 'UPLOAD_COMPLETED') return false;
                        } else if (paymentStatusFilter === 'upload_failed') {
                          if (!(tx.status === 'paid' && (tx.mediaProcessingFailed || wf === 'UPLOAD_FAILED'))) return false;
                        } else if (tx.status !== paymentStatusFilter) {
                          return false;
                        }
                      }
                      const q = paymentSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        tx.paymentReference.toLowerCase().includes(q) ||
                        (tx.phoneNumber || '').toLowerCase().includes(q) ||
                        (tx.userEmail || '').toLowerCase().includes(q) ||
                        (tx.title || '').toLowerCase().includes(q) ||
                        (tx.providerTransactionId || '').toLowerCase().includes(q)
                      );
                    })
                    .map((tx) => {
                      const isFailed = ['failed', 'insufficient_funds', 'declined', 'cancelled', 'timeout'].includes(tx.status);
                      const wf =
                        tx.workflowStatus ||
                        (tx.status === 'paid'
                          ? tx.consumedByMedia && !tx.mediaProcessingFailed
                            ? 'UPLOAD_COMPLETED'
                            : tx.mediaProcessingFailed
                              ? 'UPLOAD_FAILED'
                              : 'PAYMENT_SUCCESSFUL'
                          : tx.status === 'pending'
                            ? 'PENDING_PAYMENT'
                            : 'PAYMENT_FAILED');
                      return (
                        <div key={tx.paymentReference} className="py-3 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">
                              {tx.title ? `"${tx.title}" · ` : ''}K{tx.amount} {tx.currency} · {tx.paymentMethod} ({tx.phoneNumber})
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              Ref: <span className="font-mono text-zinc-300">{tx.paymentReference}</span>
                              {tx.providerTransactionId ? ` · Tx: ${tx.providerTransactionId}` : ''} · {tx.userEmail || tx.userId}
                            </p>
                            <p className={`text-[11px] ${isFailed || tx.mediaError ? 'text-rose-300 font-semibold' : 'text-zinc-400'}`}>
                              {tx.uploadType.toUpperCase()} · {tx.failureReason || tx.mediaError || tx.statusMessage || tx.status}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                                tx.status === 'paid'
                                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                                  : tx.status === 'pending'
                                    ? 'bg-[#D946EF]/20 border border-[#D946EF]/40 text-[#F0ABFC]'
                                    : 'bg-rose-500/20 border border-rose-400/40 text-rose-200'
                              }`}
                            >
                              {tx.status === 'paid' ? 'SUCCESSFUL' : isFailed ? (tx.status === 'cancelled' ? 'CANCELLED' : 'FAILED') : 'PENDING'}
                            </span>
                            <span
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                wf === 'UPLOAD_COMPLETED'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : wf === 'UPLOAD_FAILED'
                                    ? 'bg-orange-500/20 text-orange-200'
                                    : wf === 'UPLOAD_PROCESSING'
                                      ? 'bg-[#C8F900]/15 text-[#C8F900]'
                                      : 'bg-[#151520] text-zinc-400'
                              }`}
                            >
                              {wf}
                            </span>
                            {tx.status !== 'paid' && (
                              <button
                                type="button"
                                disabled={reconcilingRef === tx.paymentReference}
                                onClick={async () => {
                                  setReconcilingRef(tx.paymentReference);
                                  try {
                                    await adminReconcileLipilaReference(tx.paymentReference);
                                    await loadLipilaLedger();
                                    showSuccess(`Reconciled ${tx.paymentReference} against Lipila.`);
                                  } catch (err) {
                                    showError(err, 'Reconciliation failed.');
                                  } finally {
                                    setReconcilingRef(null);
                                  }
                                }}
                                className="px-3 py-1 rounded-full zed-btn-gold text-[11px] font-extrabold"
                              >
                                {reconcilingRef === tx.paymentReference ? 'Checking...' : 'Reconcile'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  {lipilaTransactions.length === 0 && (
                    <p className="py-6 text-center text-xs text-zinc-500">No server Lipila transactions yet.</p>
                  )}
                </div>
              </div>

              {/* Upload Payments + Webhooks */}
              <div className="space-y-4">
                {(() => {
                  const receiptMap = new Map<
                    string,
                    {
                      id: string;
                      paymentReference: string;
                      uploadType: string;
                      title?: string;
                      amount: number;
                      currency: string;
                      paymentMethod: string;
                      phoneNumber?: string;
                      userEmail?: string;
                      status: string;
                      workflowStatus?: string;
                      failureReason?: string;
                    }
                  >();
                  for (const p of uploadPayments) {
                    receiptMap.set(p.paymentReference || p.id, p);
                  }
                  for (const tx of lipilaTransactions) {
                    receiptMap.set(tx.paymentReference, {
                      id: tx.id || tx.paymentReference,
                      paymentReference: tx.paymentReference,
                      uploadType: tx.uploadType,
                      title: tx.title,
                      amount: tx.amount,
                      currency: tx.currency,
                      paymentMethod: tx.paymentMethod,
                      phoneNumber: tx.phoneNumber,
                      userEmail: tx.userEmail,
                      status: tx.status,
                      workflowStatus: tx.workflowStatus,
                      failureReason: tx.failureReason,
                    });
                  }
                  const combinedReceipts = Array.from(receiptMap.values());
                  const filteredReceipts = combinedReceipts.filter((p) => {
                    if (paymentStatusFilter !== 'all') {
                      const wf =
                        p.workflowStatus ||
                        (p.status === 'paid'
                          ? 'PAYMENT_SUCCESSFUL'
                          : p.status === 'pending'
                            ? 'PENDING_PAYMENT'
                            : 'PAYMENT_FAILED');
                      if (paymentStatusFilter === 'failed_any') {
                        if (!['failed', 'insufficient_funds', 'declined', 'timeout'].includes(p.status)) return false;
                      } else if (paymentStatusFilter === 'cancelled') {
                        if (p.status !== 'cancelled') return false;
                      } else if (paymentStatusFilter === 'awaiting_processing') {
                        if (!(p.status === 'paid' && wf !== 'UPLOAD_COMPLETED' && wf !== 'UPLOAD_FAILED')) return false;
                      } else if (paymentStatusFilter === 'upload_completed') {
                        if (wf !== 'UPLOAD_COMPLETED') return false;
                      } else if (paymentStatusFilter === 'upload_failed') {
                        if (wf !== 'UPLOAD_FAILED') return false;
                      } else if (p.status !== paymentStatusFilter) {
                        return false;
                      }
                    }
                    const q = paymentSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.paymentReference.toLowerCase().includes(q) ||
                      (p.phoneNumber || '').toLowerCase().includes(q) ||
                      (p.userEmail || '').toLowerCase().includes(q) ||
                      (p.title || '').toLowerCase().includes(q)
                    );
                  });

                  return (
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-zinc-400">
                        Upload Payment Receipts ({combinedReceipts.length})
                      </h4>
                      <div className="divide-y divide-white/10 max-h-56 overflow-y-auto bg-[#0B0B12] border border-white/10 rounded-2xl px-3">
                        {filteredReceipts.map((p) => (
                          <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-bold text-white truncate">
                                {p.title || p.uploadType} · K{p.amount} {p.currency}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {p.paymentMethod} ({p.phoneNumber}) · <span className="font-mono text-zinc-300">{p.paymentReference}</span>
                              </p>
                              {p.failureReason && (
                                <p className="text-[10px] text-rose-300 font-semibold truncate">{p.failureReason}</p>
                              )}
                            </div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize shrink-0 ${
                                p.status === 'paid'
                                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                                  : p.status === 'pending'
                                    ? 'bg-[#D946EF]/20 border border-[#D946EF]/40 text-[#F0ABFC]'
                                    : 'bg-rose-500/20 border border-rose-400/40 text-rose-200'
                              }`}
                            >
                              {p.status.replace('_', ' ')}
                            </span>
                          </div>
                        ))}
                        {filteredReceipts.length === 0 && (
                          <p className="py-5 text-center text-xs text-zinc-500">No upload payment receipts match this filter.</p>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-zinc-400">
                    Gateway Webhook Callback Logs ({lipilaWebhooks.length})
                  </h4>
                  <div className="divide-y divide-white/10 max-h-40 overflow-y-auto bg-[#0B0B12] border border-white/10 rounded-2xl px-3">
                    {lipilaWebhooks.slice(0, 15).map((wh) => (
                      <div key={wh.id} className="py-2 flex items-center justify-between text-[11px]">
                        <span className="font-mono text-zinc-200 truncate">{wh.paymentReference}</span>
                        <span className="text-zinc-400 shrink-0">
                          {wh.status} · {new Date(toMillis(wh.receivedAt)).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                    {lipilaWebhooks.length === 0 && (
                      <p className="py-4 text-center text-xs text-zinc-500">No webhook callbacks logged yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Encrypted Lipila Payment Gateway Configuration */}
            <form onSubmit={handleSaveLipilaConfig} className="ios-card p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                    <Key className="w-4 h-4 text-[#C8F900]" /> Payment Gateway Settings (Encrypted)
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Configure live Mobile Money credentials. API keys &amp; secrets are AES-256-GCM encrypted on the server and never exposed to the browser.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-white shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lipilaEnabled}
                    onChange={(e) => setLipilaEnabled(e.target.checked)}
                    className="accent-[#C8F900]"
                  />
                  Gateway Enabled
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Lipila API Base URL</label>
                  <input
                    type="url"
                    required
                    value={lipilaApiUrl}
                    onChange={(e) => setLipilaApiUrl(e.target.value)}
                    placeholder="https://api.lipila.dev"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Verification Mode</label>
                  <select
                    value={lipilaVerificationMode}
                    onChange={(e) => setLipilaVerificationMode(e.target.value as LipilaAdminConfig['verificationMode'])}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="gateway_and_webhook" className="bg-[#151520] text-white">Gateway Poll + Webhook</option>
                    <option value="gateway_poll_only" className="bg-[#151520] text-white">Gateway Poll Only</option>
                    <option value="strict_webhook" className="bg-[#151520] text-white">Strict Webhook Verification</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-bold text-zinc-200">Webhook Callback URL</label>
                  {lipilaConfig?.callbackUrlRecommended && (
                    <button
                      type="button"
                      onClick={() => {
                        setLipilaWebhookUrl(lipilaConfig.callbackUrlRecommended || '');
                        navigator.clipboard?.writeText(lipilaConfig.callbackUrlRecommended || '').catch(() => {});
                        setStatusMessage('Copied recommended Lipila webhook callback URL.');
                      }}
                      className="text-[11px] font-bold text-[#C8F900] inline-flex items-center gap-1 hover:underline"
                    >
                      <Copy className="w-3 h-3" /> Use Recommended
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={lipilaWebhookUrl}
                  onChange={(e) => setLipilaWebhookUrl(e.target.value)}
                  placeholder={lipilaConfig?.callbackUrlRecommended || 'https://zedvevo.xyz/api/payments/lipila/webhook'}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Merchant Chat ID</label>
                  <input
                    type="text"
                    value={lipilaMerchantChatId}
                    onChange={(e) => setLipilaMerchantChatId(e.target.value)}
                    placeholder="Merchant Chat ID"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Merchant ID</label>
                  <input
                    type="text"
                    value={lipilaMerchantId}
                    onChange={(e) => setLipilaMerchantId(e.target.value)}
                    placeholder="Optional Merchant ID"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Currency</label>
                  <input
                    type="text"
                    value={lipilaCurrency}
                    onChange={(e) => setLipilaCurrency(e.target.value)}
                    placeholder="ZMW"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-1 border-t border-white/10">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-bold text-zinc-200">Gateway API Key</span>
                    <span className={lipilaConfig?.hasApiKey ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                      {lipilaConfig?.hasApiKey ? `Saved (${lipilaConfig.apiKeyMasked})` : 'Not set'}
                    </span>
                  </div>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={lipilaApiKeyInput}
                    onChange={(e) => setLipilaApiKeyInput(e.target.value)}
                    placeholder={lipilaConfig?.hasApiKey ? 'Leave blank to keep existing API key' : 'Enter API Key'}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-bold text-zinc-200">API Secret</span>
                      <span className={lipilaConfig?.hasApiSecret ? 'text-emerald-300 font-bold' : 'text-zinc-400'}>
                        {lipilaConfig?.hasApiSecret ? 'Saved' : 'Optional'}
                      </span>
                    </div>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={lipilaApiSecretInput}
                      onChange={(e) => setLipilaApiSecretInput(e.target.value)}
                      placeholder={lipilaConfig?.hasApiSecret ? 'Leave blank to keep' : 'Enter API Secret'}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-bold text-zinc-200">Webhook Secret</span>
                      <span className={lipilaConfig?.hasWebhookSecret ? 'text-emerald-300 font-bold' : 'text-zinc-400'}>
                        {lipilaConfig?.hasWebhookSecret
                          ? lipilaConfig.webhookSecretMasked
                            ? `Saved (${lipilaConfig.webhookSecretMasked})`
                            : 'Saved'
                          : 'Optional'}
                      </span>
                    </div>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={lipilaWebhookSecretInput}
                      onChange={(e) => setLipilaWebhookSecretInput(e.target.value)}
                      placeholder={lipilaConfig?.hasWebhookSecret ? 'Leave blank to keep' : 'Enter Webhook Secret'}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                </div>
              </div>

              {lipilaTestResult && (
                <div
                  className={`rounded-xl p-3 text-xs border flex items-start gap-2 ${
                    lipilaTestResult.ok && lipilaTestResult.authenticated
                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                      : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">{lipilaTestResult.message}</p>
                    {lipilaTestResult.endpoint && (
                      <p className="text-[11px] opacity-80">Endpoint: {lipilaTestResult.endpoint}</p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={lipilaSaving}
                  className="flex-1 zed-btn-gold disabled:opacity-60 font-extrabold py-2.5 px-4 rounded-full text-xs"
                >
                  {lipilaSaving ? 'Encrypting & Saving...' : 'Save Lipila Gateway Config'}
                </button>
                <button
                  type="button"
                  disabled={lipilaTesting}
                  onClick={handleTestLipila}
                  className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold py-2.5 px-4 rounded-full text-xs inline-flex items-center gap-1.5"
                >
                  <Wifi className="w-3.5 h-3.5 text-[#C8F900]" />
                  {lipilaTesting ? 'Testing...' : 'Test Connection'}
                </button>
              </div>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setFinanceSaving(true);
                try {
                  await adminSaveSettings({
                    songPublishFeeZmw: parseFiniteNumber(songFee, 12, 0),
                    videoPublishFeeZmw: parseFiniteNumber(videoFee, 12, 0),
                    albumPublishFeeZmw: parseFiniteNumber(albumFee, 75, 0),
                    distributionFeeZmw: parseFiniteNumber(distributionFee, 150, 0),
                    annualPlanFeeZmw: parseFiniteNumber(annualFee, 250, 0),
                    platformCommissionPct: parseFiniteNumber(commission, 20, 0, 100),
                    requireUploadFee: sysRequireUploadFee,
                    adsterraPopunderUrl: popunderUrl.trim(),
                  });
                  showSuccess('Song, video, album, and distribution fees, commission, and ad network settings pushed live across all pages.');
                } catch (err) {
                  showError(err, 'Failed to save payment and network settings.');
                } finally {
                  setFinanceSaving(false);
                }
              }}
              className="ios-card p-6 space-y-4 h-fit"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-bold text-base text-white">Upload Fee, Pricing &amp; Network Configuration</h3>
                <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sysRequireUploadFee}
                    onChange={(e) => setSysRequireUploadFee(e.target.checked)}
                    className="accent-[#C8F900]"
                  />
                  Require Upload Fee
                </label>
              </div>
              <p className="text-xs text-zinc-400">
                Set separate Song, Video, Album Upload, and Music Distribution charges in real time (enter 0 for free), Pro annual pricing, and creator commission split via Lipila.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Song Upload Fee (ZMW)</label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={songFee}
                    onChange={(e) => setSongFee(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Video Upload Fee (ZMW)</label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={videoFee}
                    onChange={(e) => setVideoFee(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Album Upload Fee (ZMW)</label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={albumFee}
                    onChange={(e) => setAlbumFee(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Music Distribution Fee (ZMW)</label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={distributionFee}
                    onChange={(e) => setDistributionFee(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Annual Pro Plan (ZMW)</label>
                  <input
                    type="number"
                    min={0}
                    value={annualFee}
                    onChange={(e) => setAnnualFee(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Commission (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={commission}
                    onChange={(e) => setCommission(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Adsterra Pop-under Script URL</label>
                <input
                  type="url"
                  value={popunderUrl}
                  onChange={(e) => setPopunderUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <button
                type="submit"
                disabled={financeSaving}
                className="w-full zed-btn-gold disabled:opacity-60 font-extrabold py-3 rounded-full text-xs"
              >
                {financeSaving ? 'Saving Payment & Network Settings...' : 'Save Payment & Network Settings'}
              </button>
            </form>
          </div>
        </div>
      )}

      {tab === 'video_player' && (
        <AdminPlayerControlsSection onSuccess={showSuccess} onError={showError} />
      )}

      {tab === 'awards' && (
        <AdminAwardsSection onSuccess={showSuccess} onError={showError} />
      )}

      {tab === 'downloads' && <AdminDownloadsSection />}

      {tab === 'meta_facebook' && <AdminMetaSection />}

      {tab === 'facebook_pages' && <AdminFacebookPagesSection />}

      {tab === 'sharing' && <AdminSharingSection onSuccess={showSuccess} onError={(msg) => showError(msg, msg)} />}

      {tab === 'albums' && <AdminAlbumsSection onSuccess={showSuccess} onError={showError} />}

      {tab === 'seo_center' && <AdminSeoCenterSection onSuccess={showSuccess} onError={showError} />}

      {tab === 'routenote' && (
        <AdminRouteNoteSection
          users={Array.from(
            new Map(
              [
                ...allUsers.map((u) => [
                  u.uid,
                  {
                    uid: u.uid,
                    displayName: u.displayName || 'Artist',
                    email: u.email || '',
                    role: u.role,
                  },
                ] as const),
                ...profiles.map((p) => [
                  p.uid,
                  {
                    uid: p.uid,
                    displayName: p.displayName || 'Artist',
                    email: p.contactEmail || '',
                    role: p.role,
                  },
                ] as const),
              ]
            ).values()
          )}
          onSuccess={showSuccess}
          onError={showError}
        />
      )}
      {tab === 'appcreator24' && <AdminAppCreator24Section onSuccess={showSuccess} onError={showError} />}

      {tab === 'supabase' && (
        <div className="space-y-6">
          <div className="ios-card p-5 flex flex-wrap items-center justify-between gap-3 border border-[#A855F7]/30">
            <div>
              <p className="text-xs font-extrabold text-white flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#FACC15]" />
                Password Reset &amp; SMTP Delivery Status:{' '}
                <span className={smtpStatus?.configured && smtpStatus?.lastTestOk ? 'text-emerald-300' : 'text-amber-300'}>
                  {smtpStatus?.configured && smtpStatus?.lastTestOk
                    ? 'Verified & Connected'
                    : smtpStatus?.configured
                    ? 'Saved — Test Pending'
                    : 'SMTP Setup Needed'}
                </span>
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                {smtpStatus?.supabaseAdminAuthReady
                  ? 'SUPABASE_SECRET_KEY is active on server for direct SMTP password resets.'
                  : 'Add SUPABASE_SECRET_KEY above (plus SMTP host/credentials in System Operations) for direct Zedvevo SMTP password resets without {} timeouts.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTab('system_ops')}
              className="zed-btn-icon px-4 py-2 rounded-full text-xs font-extrabold shrink-0"
            >
              Configure SMTP in System Operations
            </button>
          </div>
          <AdminSupabaseSection onSuccess={showSuccess} onError={showError} />
        </div>
      )}

      {/* PLATFORM ACTIVITY & ADMIN AUDIT LOGS */}
      {tab === 'logs' && (() => {
        const mergedActivityMap = new Map<string, ActivityLog>();
        for (const l of serverActivityLogs) mergedActivityMap.set(l.id, l);
        for (const l of activityLogs) {
          if (!mergedActivityMap.has(l.id)) mergedActivityMap.set(l.id, l);
        }
        const mergedActivityLogs = Array.from(mergedActivityMap.values()).sort(
          (a, b) => (toMillis(b.timestamp) || 0) - (toMillis(a.timestamp) || 0)
        );
        const mergedAdminMap = new Map<string, AdminLog>();
        for (const l of serverAdminLogs) mergedAdminMap.set(l.id, l);
        for (const l of adminLogs) {
          if (!mergedAdminMap.has(l.id)) mergedAdminMap.set(l.id, l);
        }
        const mergedAdminLogs = Array.from(mergedAdminMap.values()).sort(
          (a, b) => (toMillis(b.createdAt) || 0) - (toMillis(a.createdAt) || 0)
        );

        const q = logsSearch.trim().toLowerCase();
        const filteredActivity = mergedActivityLogs.filter((entry) => {
          if (logsActionFilter !== 'all' && entry.actionType !== logsActionFilter) return false;
          if (!q) return true;
          return (
            entry.actionType.toLowerCase().includes(q) ||
            entry.userId.toLowerCase().includes(q) ||
            entry.affectedRecordId.toLowerCase().includes(q) ||
            (entry.adminId || '').toLowerCase().includes(q) ||
            (entry.details || '').toLowerCase().includes(q)
          );
        });
        const uniqueActions = Array.from(new Set(mergedActivityLogs.map((l) => l.actionType))).sort();
        return (
          <div className="space-y-6">
            <div className="ios-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-base text-white">
                    Platform Database Activity &amp; Audit History ({filteredActivity.length})
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Every user registration, role switch, upload, edit, permanent deletion, like, follow, play, comment, payment, membership, contribution, and admin setting change recorded live in production storage.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-full px-3.5 py-1.5 w-60">
                    <Search className="w-3.5 h-3.5 text-zinc-400" />
                    <input
                      type="text"
                      value={logsSearch}
                      onChange={(e) => setLogsSearch(e.target.value)}
                      placeholder="Filter user, record ID, action..."
                      className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                  <select
                    value={logsActionFilter}
                    onChange={(e) => setLogsActionFilter(e.target.value)}
                    className="bg-[#151520] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="all" className="bg-[#151520] text-white">All Action Types</option>
                    {uniqueActions.map((act) => (
                      <option key={act} value={act} className="bg-[#151520] text-white">
                        {act}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadServerAuditLogs(false)}
                    disabled={refreshingAuditLogs}
                    className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-full px-3.5 py-1.5 text-xs font-bold disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${refreshingAuditLogs ? 'animate-spin' : ''}`} />
                    Refresh Logs
                  </button>
                </div>
              </div>

              {filteredActivity.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">No matching activity records found yet.</p>
              ) : (
                <div className="divide-y divide-white/10 max-h-[460px] overflow-y-auto pr-1">
                  {filteredActivity.map((log) => (
                    <div key={log.id} className="py-3 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="px-2 py-0.5 rounded-full bg-[#C8F900]/15 border border-[#C8F900]/30 text-[#C8F900] font-extrabold text-[10px] uppercase">
                            {log.actionType.replace(/_/g, ' ')}
                          </span>
                          <span className="font-mono text-[11px] font-bold text-white truncate">
                            {log.targetType ? `${log.targetType}: ` : ''}
                            {log.affectedRecordId}
                          </span>
                        </div>
                        <span className="text-[11px] text-zinc-400 shrink-0">
                          {new Date(toMillis(log.timestamp) || Date.now()).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 break-all">
                        User: <span className="font-mono text-zinc-200">{log.userId}</span>
                        {log.adminId ? (
                          <>
                            {' '}· Admin: <span className="font-mono text-zinc-200">{log.adminEmail || log.adminId}</span>
                          </>
                        ) : null}
                        {log.details ? ` · ${log.details}` : ''}
                      </p>
                      {(log.previousValues || log.newValues) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[10px] font-mono">
                          {log.previousValues && (
                            <div className="bg-[#151520] border border-white/10 rounded-lg px-2 py-1 text-zinc-400 truncate">
                              Prev: {log.previousValues}
                            </div>
                          )}
                          {log.newValues && (
                            <div className="bg-emerald-500/15 border border-emerald-400/35 rounded-lg px-2 py-1 text-emerald-200 truncate">
                              New: {log.newValues}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ios-card p-6 space-y-3">
              <h3 className="font-bold text-base text-white">Administrator Action Logs ({mergedAdminLogs.length})</h3>
              {mergedAdminLogs.length === 0 ? (
                <p className="text-xs text-zinc-500">No administrative actions logged yet.</p>
              ) : (
                <div className="divide-y divide-white/10 max-h-[420px] overflow-y-auto pr-1">
                  {mergedAdminLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white">{log.action}</p>
                        <p className="text-zinc-400 break-words">
                          {log.targetType} {log.targetId ? `(${log.targetId})` : ''} {log.details ? `· ${log.details}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        <span className="block text-[11px] font-semibold text-[#C8F900]">{log.adminEmail}</span>
                        <span className="block text-[10px] text-zinc-400">
                          {new Date(toMillis(log.createdAt) || Date.now()).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Admin Edit / Re-Optimize Media Modal */}
      {adminEditingMedia && (
        <div className="fixed inset-0 z-50 bg-[#05050A]/80 backdrop-blur-md flex items-center justify-center p-4">
          <form onSubmit={handleSaveAdminMediaThumb} className="ios-sheet max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-extrabold text-white">
                {adminEditingMedia.kind === 'song' ? 'Edit Song Details & Artwork' : 'Edit Video Metadata & Thumbnail'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  if (adminMediaThumbPreview) URL.revokeObjectURL(adminMediaThumbPreview);
                  setAdminMediaThumbPreview('');
                  setAdminEditingMedia(null);
                }}
                className="text-xs font-bold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Title</label>
              <input
                type="text"
                required
                value={adminMediaTitle}
                onChange={(e) => setAdminMediaTitle(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>
            {adminEditingMedia.kind === 'song' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Main Artist Name</label>
                    <input
                      type="text"
                      required
                      list="zedvevo-admin-artist-names"
                      value={adminMediaArtistName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAdminMediaArtistName(val);
                        const match = profiles.find((p) => p.displayName.toLowerCase() === val.trim().toLowerCase());
                        if (match) setAdminMediaArtistId(match.uid);
                      }}
                      placeholder="Main artist name"
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                    <datalist id="zedvevo-admin-artist-names">
                      {profiles.map((p) => (
                        <option key={p.uid} value={p.displayName} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Featured Artists</label>
                    <input
                      type="text"
                      value={adminMediaFeaturing}
                      onChange={(e) => setAdminMediaFeaturing(e.target.value)}
                      placeholder="e.g. Slapdee, Chef 187"
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Producer</label>
                    <input
                      type="text"
                      value={adminMediaProducer}
                      onChange={(e) => setAdminMediaProducer(e.target.value)}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Genre</label>
                    <input
                      type="text"
                      value={adminMediaGenre}
                      onChange={(e) => setAdminMediaGenre(e.target.value)}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Album</label>
                    <input
                      type="text"
                      value={adminMediaAlbum}
                      onChange={(e) => setAdminMediaAlbum(e.target.value)}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Release Date</label>
                    <input
                      type="date"
                      value={adminMediaReleaseDate}
                      onChange={(e) => setAdminMediaReleaseDate(e.target.value)}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Song Plays / Views</label>
                    <input
                      type="number"
                      min={0}
                      max={1000000000}
                      step={1}
                      value={adminMediaPlays}
                      onChange={(e) => setAdminMediaPlays(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white tabular-nums focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input type="checkbox" checked={adminMediaPublished} onChange={(e) => setAdminMediaPublished(e.target.checked)} className="accent-[#C8F900]" />
                    Published
                  </label>
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input type="checkbox" checked={adminMediaDownloadPermitted} onChange={(e) => setAdminMediaDownloadPermitted(e.target.checked)} className="accent-[#C8F900]" />
                    Allow Download
                  </label>
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input type="checkbox" checked={adminMediaFeatured} onChange={(e) => setAdminMediaFeatured(e.target.checked)} className="accent-[#C8F900]" />
                    Featured
                  </label>
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input type="checkbox" checked={adminMediaEditorsPick} onChange={(e) => setAdminMediaEditorsPick(e.target.checked)} className="accent-[#C8F900]" />
                    Editor&apos;s Pick
                  </label>
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input type="checkbox" checked={adminMediaExclusive} onChange={(e) => setAdminMediaExclusive(e.target.checked)} className="accent-[#C8F900]" />
                    Exclusive
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Lyrics (Optional)</label>
                  <textarea
                    value={adminMediaLyrics}
                    onChange={(e) => setAdminMediaLyrics(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs h-20 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </>
            )}
            {adminEditingMedia.kind === 'video' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Artist / Creator Name</label>
                    <input
                      type="text"
                      value={adminMediaArtistName}
                      onChange={(e) => setAdminMediaArtistName(e.target.value)}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Channel Name</label>
                    <input
                      type="text"
                      value={adminMediaChannelName}
                      onChange={(e) => setAdminMediaChannelName(e.target.value)}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Category</label>
                  <select
                    value={adminMediaCategory}
                    onChange={(e) => setAdminMediaCategory(e.target.value as VideoItem['category'])}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="music" className="bg-[#151520] text-white">Music Video</option>
                    <option value="interview" className="bg-[#151520] text-white">Interview</option>
                    <option value="documentary" className="bg-[#151520] text-white">Documentary</option>
                    <option value="short" className="bg-[#151520] text-white">Short</option>
                    <option value="live" className="bg-[#151520] text-white">Live Performance</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adminMediaPublished}
                      onChange={(e) => setAdminMediaPublished(e.target.checked)}
                      className="accent-[#C8F900]"
                    />
                    Published
                  </label>
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adminMediaFeatured}
                      onChange={(e) => setAdminMediaFeatured(e.target.checked)}
                      className="accent-[#C8F900]"
                    />
                    Featured
                  </label>
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adminMediaRecommended}
                      onChange={(e) => setAdminMediaRecommended(e.target.checked)}
                      className="accent-[#C8F900]"
                    />
                    Recommended
                  </label>
                  <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adminMediaDownloadPermitted}
                      onChange={(e) => setAdminMediaDownloadPermitted(e.target.checked)}
                      className="accent-[#C8F900]"
                    />
                    Allow Download
                  </label>
                </div>
              </>
            )}
            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Description / SEO Summary</label>
              <textarea
                value={adminMediaDesc}
                onChange={(e) => setAdminMediaDesc(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs h-20 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#151520] border border-white/15 shrink-0">
                <SmartImage
                  src={
                    adminMediaThumbPreview ||
                    (adminEditingMedia.kind === 'song'
                      ? adminEditingMedia.track?.coverUrl
                      : adminEditingMedia.video?.thumbnailUrl)
                  }
                  alt={adminMediaTitle || 'Artwork preview'}
                  fallbackType={adminEditingMedia.kind === 'song' ? 'music' : 'video'}
                  className="w-full h-full object-cover"
                />
              </div>
              <label className="flex-1 bg-[#151520] border border-dashed border-white/20 hover:border-[#C8F900] rounded-xl p-3 text-center text-xs font-bold text-white cursor-pointer transition-colors">
                {adminMediaThumbFile
                  ? adminMediaThumbFile.name
                  : 'Replace Cover Artwork (Original Quality Preserved)'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (adminMediaThumbPreview) URL.revokeObjectURL(adminMediaThumbPreview);
                    setAdminMediaThumbFile(f);
                    setAdminMediaThumbPreview(f ? URL.createObjectURL(f) : '');
                  }}
                  className="hidden"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={adminMediaSaving}
              className="w-full zed-btn-gold font-extrabold py-2.5 rounded-full text-xs"
            >
              {adminMediaSaving ? 'Saving Changes to Database...' : 'Save Changes'}
            </button>
          </form>
        </div>
      )}

      {/* Permanent Content Deletion Confirmation Modal */}
      {confirmDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-[#05050A]/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="ios-sheet max-w-md w-full p-6 space-y-4 shadow-2xl border border-rose-400/35">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-400/35 text-rose-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </span>
              <div>
                <h3 className="font-display text-base font-extrabold text-white">
                  Confirm Permanent Deletion
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  You are about to permanently delete <span className="font-bold text-white">&quot;{confirmDeleteTarget.title}&quot;</span>
                  {confirmDeleteTarget.subtitle ? ` (${confirmDeleteTarget.subtitle})` : ''}.
                </p>
              </div>
            </div>
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-200 space-y-1">
              <p className="font-bold text-white">This action cannot be undone:</p>
              <p>
                The database record, unreferenced audio and artwork files, playlist/album references, search listings, and chart placements will be permanently removed and logged in the audit history.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmDeleteBusy}
                onClick={() => setConfirmDeleteTarget(null)}
                className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmDeleteBusy}
                onClick={async () => {
                  setConfirmDeleteBusy(true);
                  try {
                    await adminDeleteContent(confirmDeleteTarget.collection, confirmDeleteTarget.id);
                    if (confirmDeleteTarget.reportId) {
                      await adminResolveReport(
                        confirmDeleteTarget.reportId,
                        'resolved',
                        reportNotes[confirmDeleteTarget.reportId] || 'Content permanently removed by administrator'
                      );
                    }
                    showSuccess(`Permanently deleted "${confirmDeleteTarget.title}" from database.`);
                    setConfirmDeleteTarget(null);
                  } catch (err) {
                    showError(err, 'Permanent deletion failed.');
                  } finally {
                    setConfirmDeleteBusy(false);
                  }
                }}
                className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {confirmDeleteBusy ? 'Deleting Permanently...' : 'Permanently Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Edit User & Artist Account Modal */}
      {editingUserModal && (
        <div className="fixed inset-0 z-50 bg-[#05050A]/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setEditingUserSaving(true);
              try {
                await adminUpdateUserAccount(editingUserModal.uid, {
                  displayName: editingUserModal.displayName.trim(),
                  username: editingUserModal.username.trim().replace(/^@+/, ''),
                  email: editingUserModal.email.trim(),
                  role: editingUserModal.role,
                  genre: editingUserModal.genre.trim(),
                  city: editingUserModal.city.trim(),
                  country: editingUserModal.country.trim(),
                  bio: editingUserModal.bio.trim(),
                  followersCount: Math.max(0, Math.floor(Number(editingUserModal.followersCount) || 0)),
                  verified: editingUserModal.verified,
                  featured: editingUserModal.featured,
                  isSubscribed: editingUserModal.isSubscribed,
                  suspended: editingUserModal.suspended,
                  propagateArtistName: editingUserModal.propagateArtistName,
                  youtubeChannelUrl: (ytPreviewResult?.channel?.url || editingUserModal.youtubeChannelUrl).trim(),
                  youtubeChannelId: (ytPreviewResult?.channel?.id || editingUserModal.youtubeChannelId || '').trim(),
                });
                showSuccess(`Updated account "${editingUserModal.displayName}" in production database.`);
                setEditingUserModal(null);
              } catch (err) {
                showError(err, 'Failed to update user account.');
              } finally {
                setEditingUserSaving(false);
              }
            }}
            className="ios-sheet max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-base font-extrabold text-white">
                  Edit User &amp; Artist Account
                </h3>
                <p className="text-[11px] font-mono text-zinc-400">{editingUserModal.uid}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUserModal(null)}
                className="text-xs font-bold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Display / Artist Name</label>
                <input
                  type="text"
                  required
                  value={editingUserModal.displayName}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, displayName: e.target.value })}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Username Handle</label>
                <input
                  type="text"
                  value={editingUserModal.username}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, username: e.target.value })}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Account Email</label>
                <input
                  type="email"
                  value={editingUserModal.email}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, email: e.target.value })}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Account Role</label>
                <select
                  value={editingUserModal.role}
                  onChange={(e) =>
                    setEditingUserModal({ ...editingUserModal, role: e.target.value as AccountRole })
                  }
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                >
                  <option value="listener" className="bg-[#151520] text-white">Music Listener / Fan</option>
                  <option value="artist" className="bg-[#151520] text-white">Artist</option>
                  <option value="creator" className="bg-[#151520] text-white">Content Creator</option>
                  <option value="label" className="bg-[#151520] text-white">Record Label</option>
                  <option value="influencer" className="bg-[#151520] text-white">Influencer</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Genre / Niche</label>
                <input
                  type="text"
                  value={editingUserModal.genre}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, genre: e.target.value })}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">City</label>
                <input
                  type="text"
                  value={editingUserModal.city}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, city: e.target.value })}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-zinc-200 mb-1">Followers Count</label>
                <input
                  type="number"
                  min={0}
                  max={1000000000}
                  step={1}
                  value={editingUserModal.followersCount}
                  onChange={(e) =>
                    setEditingUserModal({
                      ...editingUserModal,
                      followersCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white tabular-nums focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-zinc-200 mb-1">Bio</label>
              <textarea
                rows={2}
                value={editingUserModal.bio}
                onChange={(e) => setEditingUserModal({ ...editingUserModal, bio: e.target.value })}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 resize-none focus:outline-none focus:border-[#C8F900]"
              />
            </div>

            <div className="bg-[#0B0B12] border border-white/10 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-white flex items-center gap-1.5">
                  <Youtube className="w-3.5 h-3.5 text-rose-400" />
                  Real-Time YouTube Channel Link
                </label>
                {editingUserModal.youtubeChannelUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUserModal({
                        ...editingUserModal,
                        youtubeChannelUrl: '',
                        youtubeChannelId: '',
                      });
                      setYtPreviewResult(null);
                      setYtPreviewError('');
                    }}
                    className="text-[11px] font-bold text-rose-300 hover:underline"
                  >
                    Clear Link
                  </button>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={editingUserModal.youtubeChannelUrl}
                  onChange={(e) => {
                    setEditingUserModal({ ...editingUserModal, youtubeChannelUrl: e.target.value });
                    setYtPreviewError('');
                    setYtPreviewResult(null);
                  }}
                  placeholder="https://www.youtube.com/@artist or channel/UC..."
                  className="flex-1 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <button
                  type="button"
                  disabled={ytPreviewLoading || !editingUserModal.youtubeChannelUrl.trim()}
                  onClick={async () => {
                    setYtPreviewLoading(true);
                    setYtPreviewError('');
                    setYtPreviewResult(null);
                    try {
                      const headers = await getSupabaseSyncAuthHeaders({ 'Content-Type': 'application/json' });
                      const res = await fetch('/api/admin/youtube/preview-channel', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ channelUrl: editingUserModal.youtubeChannelUrl.trim() }),
                      });
                      const json = await res.json().catch(() => ({}));
                      if (!res.ok || !json?.ok) {
                        setYtPreviewError(json?.error || 'Could not load videos from that YouTube channel.');
                      } else {
                        setYtPreviewResult({
                          channel: json.channel,
                          videos: Array.isArray(json.videos) ? json.videos : [],
                        });
                        setEditingUserModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                youtubeChannelUrl: json.channel?.url || prev.youtubeChannelUrl,
                                youtubeChannelId: json.channel?.id || prev.youtubeChannelId,
                              }
                            : prev
                        );
                      }
                    } catch (err) {
                      setYtPreviewError(err instanceof Error ? err.message : 'Unable to reach channel preview endpoint.');
                    } finally {
                      setYtPreviewLoading(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-full zed-btn-gold disabled:opacity-60 text-xs font-extrabold whitespace-nowrap"
                >
                  {ytPreviewLoading ? 'Checking...' : 'Verify & Preview'}
                </button>
              </div>
              <p className="text-[11px] text-zinc-400">
                Videos from this linked YouTube channel appear live on the artist&apos;s public and profile video sections.
              </p>
              {ytPreviewError && (
                <p className="text-[11px] font-semibold text-rose-200 bg-rose-500/15 border border-rose-400/35 rounded-xl px-2.5 py-1.5">
                  {ytPreviewError}
                </p>
              )}
              {ytPreviewResult && (
                <div className="bg-[#151520] border border-white/15 rounded-xl p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-white truncate">
                      {ytPreviewResult.channel.title} ({ytPreviewResult.videos.length} live videos found)
                    </span>
                    <a
                      href={ytPreviewResult.channel.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#C8F900] font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      Open <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {ytPreviewResult.videos.slice(0, 3).map((vid) => (
                    <div key={vid.youtubeId} className="flex items-center gap-2 text-[11px]">
                      <img
                        src={vid.thumbnailUrl}
                        alt={vid.title}
                        className="w-12 h-7 rounded object-cover bg-[#05050A] shrink-0 border border-white/10"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-white truncate">{vid.title}</p>
                        <p className="text-[10px] text-zinc-400 tabular-nums">
                          {formatViewsMetric(vid.viewCount || 0)}
                          {vid.duration ? ` · ${vid.duration}` : ''}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingUserModal.verified}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, verified: e.target.checked })}
                  className="accent-[#C8F900]"
                />
                Verified Badge
              </label>
              <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingUserModal.featured}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, featured: e.target.checked })}
                  className="accent-[#C8F900]"
                />
                Featured Profile
              </label>
              <label className="flex items-center gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2 font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingUserModal.isSubscribed}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, isSubscribed: e.target.checked })}
                  className="accent-[#C8F900]"
                />
                Pro Subscription Active
              </label>
              <label className="flex items-center gap-2 bg-amber-500/15 border border-amber-400/35 rounded-xl px-3 py-2 font-semibold text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingUserModal.suspended}
                  onChange={(e) => setEditingUserModal({ ...editingUserModal, suspended: e.target.checked })}
                  className="accent-[#C8F900]"
                />
                Suspended
              </label>
            </div>

            <label className="flex items-center gap-2 bg-[#D946EF]/15 border border-[#D946EF]/35 rounded-xl px-3 py-2 text-xs font-bold text-[#F0ABFC] cursor-pointer">
              <input
                type="checkbox"
                checked={editingUserModal.propagateArtistName}
                onChange={(e) =>
                  setEditingUserModal({ ...editingUserModal, propagateArtistName: e.target.checked })
                }
                className="accent-[#C8F900]"
              />
              Propagate updated name across this creator&apos;s songs, albums, and videos
            </label>

            <button
              type="submit"
              disabled={editingUserSaving}
              className="w-full zed-btn-gold disabled:opacity-60 font-extrabold py-2.5 rounded-full text-xs"
            >
              {editingUserSaving ? 'Saving Account to Database...' : 'Save Account Changes'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
