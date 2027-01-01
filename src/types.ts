export type AccountRole = 'listener' | 'artist' | 'creator' | 'label' | 'influencer';
export type UserRole = AccountRole | 'admin';

export interface HomepageSectionConfig {
  id: string;
  title: string;
  enabled: boolean;
}

export interface SocialLinks {
  website?: string;
  youtube?: string;
  instagram?: string;
  facebook?: string;
  tiktok?: string;
  twitter?: string;
  spotify?: string;
  whatsapp?: string;
  helpEnabled?: boolean;
  helpLabel?: string;
  helpMessage?: string;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  username?: string;
  role: AccountRole;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  location?: string;
  country?: string;
  city?: string;
  genre?: string;
  contactEmail?: string;
  contactPhone?: string;
  socialLinks?: SocialLinks;
  youtubeChannelUrl?: string;
  youtubeChannelId?: string;
  verified: boolean;
  featured?: boolean;
  followersCount: number;
  followingCount: number;
  followerIds?: string[];
  followingIds?: string[];
  managedArtistIds?: string[];
  managedByLabelId?: string;
  onboardingCompleted?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArtistProfile {
  uid: string;
  artistName: string;
  genre: string;
  country: string;
  city: string;
  bio?: string;
  avatarUrl?: string;
  youtubeChannelUrl?: string;
  youtubeChannelId?: string;
  socialLinks?: SocialLinks;
  verified: boolean;
  followersCount: number;
  followingCount: number;
  followerIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivate {
  uid: string;
  email: string;
  displayName: string;
  role: AccountRole;
  isSubscribed: boolean;
  subscriptionExpiry?: string;
  suspended: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArtworkClaimRequest {
  id: string;
  title: string;
  projectType: 'single' | 'ep' | 'album' | 'video' | 'promo';
  description: string;
  status: 'pending' | 'in_progress' | 'completed';
  submittedAt: string;
  notes?: string;
}

export interface ArtistMembershipRecord {
  userId: string;
  email: string;
  displayName: string;
  plan: 'annual_k250';
  status: 'active' | 'expired' | 'revoked';
  amountPaidZmw: number;
  paymentReference: string;
  providerTransactionId?: string;
  startedAt: string;
  expiresAt: string;
  freeUploadsEnabled: boolean;
  freePromotionEnabled: boolean;
  freeArtworksTotal: number;
  freeArtworksUsed: number;
  artworkRequests: ArtworkClaimRequest[];
  updatedAt: string;
  updatedBy?: string;
}

export interface ThumbnailVariants {
  cover1000?: string;
  thumb1280?: string;
  og1200?: string;
  mobile480?: string;
}

export interface MusicTrack {
  id: string;
  slug?: string;
  title: string;
  artistId: string;
  artistName: string;
  featuring?: string;
  producer?: string;
  album?: string;
  albumId?: string;
  genre: string;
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
  mediaType?: 'song' | 'podcast_episode';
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
  featured?: boolean;
  editorsPick?: boolean;
  exclusive?: boolean;
  lyrics?: string;
  description?: string;
  releaseDate: string;
  plays: number;
  likes: number;
  downloads: number;
  isPublished: boolean;
  isPaidPublish: boolean;
  copyrightConfirmed: boolean;
  mediaKind?: 'track' | 'podcast_episode';
  podcastId?: string;
  podcastTitle?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AlbumItem {
  id: string;
  slug?: string;
  title: string;
  artistId: string;
  artistName: string;
  coverUrl: string;
  ogImageUrl?: string;
  mobileThumbnailUrl?: string;
  thumbnailVariants?: ThumbnailVariants;
  imageAlt?: string;
  genre: string;
  albumType?: 'EP' | 'Full Album';
  featuredArtists?: string;
  producerCredits?: string;
  releaseDate: string;
  description?: string;
  trackIds: string[];
  plays?: number;
  likes?: number;
  featured?: boolean;
  isPublished: boolean;
  paymentStatus?: string;
  amountPaidZmw?: number;
  paidByAdminBypass?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlaylistItem {
  id: string;
  title: string;
  ownerId: string;
  ownerName: string;
  coverUrl?: string;
  description?: string;
  trackIds: string[];
  isPublic: boolean;
  isEditorial?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PodcastShow {
  id: string;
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
  likes: number;
  plays: number;
  episodesCount: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PodcastEpisode {
  id: string;
  podcastId: string;
  podcastTitle: string;
  hostName: string;
  title: string;
  description?: string;
  audioUrl: string;
  coverUrl: string;
  duration: string;
  durationSec: number;
  category: string;
  episodeNumber: number;
  featured?: boolean;
  exclusive?: boolean;
  isPublished: boolean;
  scheduledAt?: string;
  plays: number;
  likes: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WeeklyTopSongEntry {
  id: string;
  periodId: string;
  weekStart: string;
  weekEnd: string;
  rank: number;
  trackId: string;
  title: string;
  artistId: string;
  artistName: string;
  coverUrl: string;
  weeklyStreams: number;
  totalStreams: number;
  weeklyLikes: number;
  uniqueListeners: number;
  score: number;
  featured?: boolean;
  isOverride?: boolean;
  updatedAt?: unknown;
}

export interface YouTubeUploadJob {
  id: string;
  artistId: string;
  artistName: string;
  title: string;
  description?: string;
  privacyStatus?: 'public' | 'unlisted' | 'private';
  category?: 'music' | 'interview' | 'documentary' | 'short' | 'live';
  channelHandle?: string;
  youtubeId?: string;
  thumbnailUrl?: string;
  fileHash?: string;
  retryFileUrl?: string;
  status: 'uploading' | 'completed' | 'failed';
  progress: number;
  errorMessage?: string;
  publishedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface YouTubeUploadHistoryEntry {
  id: string;
  jobId: string;
  artistId: string;
  artistName: string;
  title: string;
  youtubeId?: string;
  channelHandle?: string;
  fileHash?: string;
  status: 'completed' | 'failed';
  errorMessage?: string;
  publishedAt?: string;
  createdAt?: unknown;
}

export type LikeTargetType = 'song' | 'album' | 'video' | 'podcast' | 'podcast_episode' | 'feed';

export interface UnifiedLike {
  id: string;
  targetType: LikeTargetType;
  targetId: string;
  userId: string;
  title?: string;
  subtitle?: string;
  imageUrl?: string;
  createdAt?: unknown;
}

export type AdvertisementPlacement =
  | 'homepage_hero'
  | 'home_above'
  | 'home_between_sections'
  | 'home_below_featured'
  | 'home_between_collections'
  | 'music'
  | 'music_between_albums'
  | 'music_discovery'
  | 'music_player_art'
  | 'videos'
  | 'videos_between_collections'
  | 'videos_discovery'
  | 'video_player_below'
  | 'podcasts'
  | 'podcasts_between_collections'
  | 'artists_discovery'
  | 'artist_profile'
  | 'search'
  | 'search_between_groups'
  | 'library'
  | 'feed'
  | 'between_collections'
  | 'promotional_banner'
  | 'all_placements';

export type AdvertisementFormat =
  | 'banner'
  | 'native_banner'
  | 'social_bar'
  | 'popunder'
  | 'direct_link'
  | 'display'
  | 'responsive'
  | 'native'
  | 'video'
  | 'interstitial'
  | 'promotional_banner'
  | 'sponsored_content'
  | 'custom_html'
  | 'ad_network_script';

export type AdsterraPlacementKey =
  | 'homepage_hero'
  | 'music'
  | 'videos'
  | 'podcasts'
  | 'feed'
  | 'song_download'
  | 'video_download'
  | 'between_listings';

export type AdsterraManagedFormat =
  | 'popunder'
  | 'social_bar'
  | 'native_banner'
  | 'display'
  | 'direct_link';

export interface AdsterraPlacementConfig {
  enabled: boolean;
  name?: string;
  domainId?: number | string;
  placementId?: number | string;
  zoneId?: string;
  format?: AdvertisementFormat;
  adCode?: string;
  position?: AdsterraPlacementKey;
  deviceTargeting?: DeviceTargeting;
  pageTargeting?: string[];
  frequencySeconds?: number;
  maxPerSession?: number;
}

export interface AdsterraManagedPlacement {
  id: string;
  name: string;
  format: AdsterraManagedFormat;
  domainId?: string;
  placementId?: string;
  adCode?: string;
  smartlinkUrl?: string;
  position: AdsterraPlacementKey;
  enabled: boolean;
  deviceTargeting: DeviceTargeting;
  pageTargeting: string[];
  frequencySeconds: number;
  maxPerSession: number;
  updatedAt?: string;
}

export interface AdsterraConfig {
  enabled: boolean;
  publisherId?: string;
  socialBarEnabled?: boolean;
  socialBarZoneId?: string;
  socialBarCode?: string;
  popunderEnabled?: boolean;
  popunderZoneId?: string;
  popunderCode?: string;
  popunderUrl?: string;
  popunderDownloadOnly?: boolean;
  popunderFrequencySeconds?: number;
  placements?: Partial<Record<AdsterraPlacementKey, AdsterraPlacementConfig>>;
  managedPlacements?: AdsterraManagedPlacement[];
  lastSyncedAt?: string;
  updatedAtMs?: number;
}

export type DeviceTargeting = 'all' | 'mobile' | 'desktop';

export type AdProvider =
  | 'Direct'
  | 'Adsterra'
  | 'AdMaven'
  | 'HilltopAds'
  | 'AdMob'
  | 'Google Ads'
  | 'Google AdSense'
  | 'Custom Ad Network';

export interface SingleAdNetworkConfig {
  enabled: boolean;
  publisherId?: string;
  appId?: string;
  unitId?: string;
  bannerCode?: string;
  popunderEnabled?: boolean;
  popunderUrl?: string;
  popunderCode?: string;
}

export interface AdNetworksConfig {
  admaven?: SingleAdNetworkConfig;
  hilltopads?: SingleAdNetworkConfig;
  admob?: SingleAdNetworkConfig;
  googleAds?: SingleAdNetworkConfig;
}

export interface AdvertisementItem {
  id: string;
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
  impressions: number;
  clicks: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdvertisementAnalyticEvent {
  id: string;
  adId: string;
  adTitle?: string;
  placement: string;
  eventType: 'impression' | 'click';
  userId: string;
  createdAt?: unknown;
}

export interface JingleItem {
  id: string;
  title: string;
  url: string;
  durationSec?: number;
  priority?: number;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface JingleSettings {
  enabled: boolean;
  jingleUrl: string;
  jingleName?: string;
  position: 'beginning' | 'end' | 'both';
  offsetSec: number;
  volume: number;
  rotationMode?: 'random' | 'fixed';
  activeJingleId?: string;
  jingles?: JingleItem[];
  workerUrl?: string;
  hasWorkerUrl?: boolean;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface AudioProcessingJob {
  id: string;
  trackId: string;
  trackTitle: string;
  artistId: string;
  artistName: string;
  originalAudioUrl: string;
  brandedAudioUrl?: string;
  jingleId?: string;
  jingleUrl?: string;
  jingleTitle?: string;
  status: 'completed' | 'pending_jingle' | 'failed';
  message?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DownloadRecord {
  id: string;
  userId: string;
  trackId: string;
  trackTitle: string;
  artistName: string;
  audioUrl: string;
  format?: 'mp3' | 'mp4' | 'original';
  itemType?: 'track' | 'video' | 'audio';
  fileSize?: number;
  quality?: string;
  status?: 'completed' | 'failed' | 'expired';
  jobId?: string;
  expiresAt?: string;
  createdAt?: unknown;
}

export type DownloadFormatOption = 'mp3' | 'mp4' | 'original';

export interface MediaQualityOption {
  id: string;
  label: string;
  format: DownloadFormatOption;
  bitrateKbps?: number;
  width?: number;
  height?: number;
  estimatedBytes?: number;
  recommended?: boolean;
}

export interface MediaProbeResponse {
  ok: boolean;
  authorized: boolean;
  filename?: string;
  mediaKind?: 'audio' | 'video';
  ext?: string;
  mimeType?: string;
  sizeBytes?: number;
  durationSec?: number;
  durationFormatted?: string;
  width?: number;
  height?: number;
  videoCodec?: string;
  audioCodec?: string;
  audioBitrateKbps?: number;
  ffmpegAvailable?: boolean;
  qualities: MediaQualityOption[];
  error?: string;
  missingFile?: boolean;
  resolvedFileUrl?: string;
  settings?: {
    mp3Enabled: boolean;
    mp4Enabled: boolean;
    originalEnabled: boolean;
    requireAuth: boolean;
  };
}

export interface DownloadJobInfo {
  id: string;
  mediaId: string;
  mediaType: 'song' | 'video';
  title: string;
  artistName: string;
  format: DownloadFormatOption;
  qualityId: string;
  qualityLabel: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  stage: string;
  outputFilename?: string;
  outputMimeType?: string;
  outputSizeBytes?: number;
  outputDurationSec?: number;
  jingleMixed?: boolean;
  downloadUrl?: string;
  expiresAt?: string;
  errorMessage?: string;
  downloadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadEventLogItem {
  id: string;
  eventType:
    | 'download_started'
    | 'download_completed'
    | 'download_failed'
    | 'popunder_triggered'
    | 'popunder_blocked'
    | 'popunder_skipped_cap'
    | 'popunder_disabled';
  mediaId?: string;
  mediaTitle?: string;
  format?: string;
  detail?: string;
  userUid?: string;
  createdAt: string;
}

export interface DownloadSettingsConfig {
  mp3Enabled: boolean;
  mp4Enabled: boolean;
  originalEnabled: boolean;
  requireAuth: boolean;
  defaultAudioBitrateKbps: 128 | 192 | 320;
  defaultVideoPreset: 'veryfast' | 'fast' | 'medium';
  maxFileSizeMb: number;
  dailyUserLimit: number;
  artifactTtlMinutes: number;
  ffmpegAvailable?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface DownloadCenterTarget {
  mediaId: string;
  mediaType: 'song' | 'video';
  title: string;
  artistName: string;
  thumbnailUrl?: string;
  fileUrl?: string;
  fallbackFileUrls?: string[];
  coverUrl?: string;
  jingleUrl?: string;
  album?: string;
  duration?: string;
  downloadPermitted?: boolean;
  isYouTube?: boolean;
  youtubeId?: string;
}

export interface FacebookShareTarget {
  mediaId: string;
  mediaType: 'song' | 'video';
  slug?: string;
  title: string;
  artistName: string;
  description?: string;
  thumbnailUrl?: string;
  ogImageUrl?: string;
  videoUrl?: string;
  youtubeId?: string;
  shareUrl: string;
}

export interface MetaPublicConfig {
  enabled: boolean;
  appId: string;
  pageName: string;
  pageUrl: string;
  connected: boolean;
  sharingEnabled: boolean;
  reelsEnabled: boolean;
  storiesEnabled: boolean;
  autoPromptPublish: boolean;
  autoPublishSongs?: boolean;
  autoPublishVideos?: boolean;
}

export interface MetaAdminConfig {
  enabled: boolean;
  appId: string;
  pageId: string;
  pageName: string;
  pageUrl: string;
  hasAppSecret: boolean;
  appSecretMasked: string;
  hasPageAccessToken: boolean;
  pageAccessTokenMasked: string;
  hasUserAccessToken?: boolean;
  userAccessTokenMasked?: string;
  hasWebhookVerifyToken: boolean;
  webhookVerifyTokenMasked: string;
  sharingEnabled: boolean;
  reelsEnabled: boolean;
  storiesEnabled: boolean;
  autoPromptPublish: boolean;
  autoPublishSongs: boolean;
  autoPublishVideos: boolean;
  defaultCaptionTemplate: string;
  permissions: string[];
  tokenExpiresAt: string;
  lastTestedAt: string;
  lastTestStatus: 'connected' | 'error' | 'untested';
  lastTestMessage: string;
  graphApiVersion: string;
  updatedAt: string;
  updatedBy: string;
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

export type FacebookConnectionStatus = 'connected' | 'error' | 'untested' | 'disabled';

export interface FacebookPageAdminItem {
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

export interface FacebookPagePublicItem {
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

export interface FacebookFeedPost {
  id: string;
  fbPostId: string;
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

export interface FacebookPostEngagement {
  id: string;
  likesCount: number;
  commentsCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FacebookSyncLogItem {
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

export interface DiscoveredFacebookPageItem {
  pageId: string;
  pageName: string;
  username?: string;
  about?: string;
  pageUrl: string;
  pictureUrl?: string;
  followersCount?: number;
  alreadyConnected: boolean;
  selectionToken: string;
}

export interface StreamingHistoryEntry {
  id: string;
  userId: string;
  trackId: string;
  mediaKind?: 'track' | 'podcast_episode';
  title: string;
  artistName: string;
  coverUrl: string;
  playedAt?: unknown;
}

export interface WatchHistoryEntry {
  id: string;
  userId: string;
  videoId: string;
  youtubeId?: string;
  title: string;
  artistName: string;
  thumbnailUrl: string;
  duration?: string;
  progressSec?: number;
  views?: number;
  watchedAt?: unknown;
}

export interface UserVideoPreferences {
  uid?: string;
  autoplay: boolean;
  playbackRate: number;
  preferredQuality: string;
  captionsEnabled: boolean;
  muted?: boolean;
  volume?: number;
  notificationsChannelIds?: string[];
  updatedAt?: unknown;
}

export interface VideoBookmark {
  videoId: string;
  userId: string;
  youtubeId?: string;
  title?: string;
  artistName?: string;
  thumbnailUrl?: string;
  createdAt?: unknown;
}

export interface AdminLog {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId?: string;
  details?: string;
  createdAt?: unknown;
}

export type ActivityActionType =
  | 'user_registered'
  | 'user_login'
  | 'role_changed'
  | 'song_uploaded'
  | 'song_updated'
  | 'song_deleted'
  | 'artwork_updated'
  | 'video_uploaded'
  | 'video_updated'
  | 'video_deleted'
  | 'artist_profile_updated'
  | 'profile_updated'
  | 'like_toggled'
  | 'follow_toggled'
  | 'play_recorded'
  | 'view_recorded'
  | 'comment_created'
  | 'comment_deleted'
  | 'payment_created'
  | 'payment_status_updated'
  | 'admin_settings_updated'
  | 'admin_user_updated'
  | 'admin_content_deleted'
  | 'advertisement_updated'
  | 'report_updated';

export interface ActivityLog {
  id: string;
  userId: string;
  actionType: ActivityActionType;
  affectedRecordId: string;
  targetType?: string;
  previousValues?: string;
  newValues?: string;
  details?: string;
  adminId?: string;
  adminEmail?: string;
  timestamp: string;
  createdAt?: unknown;
}

export interface VideoItem {
  id: string;
  slug?: string;
  title: string;
  artistId: string;
  artistName: string;
  channelName?: string;
  authorAvatarUrl?: string;
  verified?: boolean;
  thumbnailUrl: string;
  ogImageUrl?: string;
  mobileThumbnailUrl?: string;
  thumbnailVariants?: ThumbnailVariants;
  imageAlt?: string;
  seoTitle?: string;
  seoDescription?: string;
  publicUrl?: string;
  mediaType?: 'video';
  videoUrl?: string;
  allowedDownloadUrl?: string;
  youtubeId?: string;
  sourceType: 'device' | 'youtube';
  category: 'music' | 'interview' | 'documentary' | 'short' | 'live';
  duration?: string;
  description?: string;
  releaseDate: string;
  views: number;
  likes: number;
  dislikes?: number;
  commentsCount: number;
  featured?: boolean;
  recommended?: boolean;
  downloadPermitted?: boolean;
  isPublished: boolean;
  fileHash?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeedPost {
  id: string;
  slug?: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  userRole: UserRole;
  content: string;
  mediaUrl?: string;
  mediaType: 'none' | 'image' | 'video' | 'track';
  trackId?: string;
  likes: number;
  commentsCount: number;
  reposts: number;
  isSponsored: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeedComment {
  id: string;
  postId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  content: string;
  parentCommentId?: string;
  replyToUserName?: string;
  createdAt?: unknown;
}

export interface VideoComment {
  id: string;
  videoId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  content: string;
  parentCommentId?: string;
  replyToUserName?: string;
  createdAt?: unknown;
}

export interface SavedPost {
  id: string;
  postId: string;
  userId: string;
  createdAt?: unknown;
}

export interface ContentReport {
  id: string;
  targetType: 'video' | 'post' | 'song' | 'user' | 'comment';
  targetId: string;
  targetTitle?: string;
  reporterId: string;
  reporterName: string;
  reason: string;
  details?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  moderatorNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LipilaAdminConfig {
  enabled: boolean;
  apiUrl: string;
  webhookUrl: string;
  callbackUrlRecommended?: string;
  merchantChatId: string;
  merchantId: string;
  currency: 'ZMW' | string;
  verificationMode: 'gateway_and_webhook' | 'gateway_poll_only' | 'strict_webhook';
  hasApiKey: boolean;
  hasApiSecret: boolean;
  hasWebhookSecret: boolean;
  apiKeyMasked: string;
  webhookSecretMasked?: string;
  persistedDurably?: boolean;
  adminSdkReady?: boolean;
  credentialSource?: string;
  storageBackend?: string;
  persistenceWarning?: string;
  hasEnvFallback?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface YouTubeAdminConfig {
  autoPublishYouTube: boolean;
  autoPublishEnabled: boolean;
  officialHandle: string;
  oauthClientId?: string;
  oauthClientIdMasked: string;
  apiKeyMasked: string;
  hasOauthClientId: boolean;
  hasApiKey: boolean;
  hasOauthClientSecret: boolean;
  hasRefreshToken: boolean;
  forced?: boolean;
  adminSettingsPersisted?: boolean;
  persistedDurably?: boolean;
  persistenceWarning?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ServerStorageStats {
  uploadsDir: string;
  totalFiles: number;
  totalBytes: number;
  audioCount: number;
  audioBytes: number;
  videoCount: number;
  videoBytes: number;
  imageCount: number;
  imageBytes: number;
  otherCount: number;
  otherBytes: number;
}

export interface AdCampaign {
  id: string;
  title: string;
  provider: 'Adsterra' | 'Google AdSense' | 'Direct';
  placement:
    | 'homepage_hero'
    | 'music_banner'
    | 'video_banner'
    | 'feed_sponsored'
    | AdvertisementPlacement;
  imageUrl?: string;
  targetUrl?: string;
  impressions: number;
  clicks: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HeroBanner {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl: string;
  targetTab: 'home' | 'music' | 'videos' | 'podcasts' | 'feed' | 'awards';
  active: boolean;
  createdAt?: unknown;
}

export type MobileMoneyNetwork = 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money' | 'Visa / Mastercard';

export interface UploadRecord {
  id: string;
  userId: string;
  uploadType: 'song' | 'video';
  title: string;
  status: 'draft' | 'awaiting_payment' | 'paid' | 'processing' | 'published' | 'failed';
  feeZmw: number;
  paymentReference?: string;
  contentId?: string;
  errorMessage?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentUploadWorkflowStatus =
  | 'PENDING_PAYMENT'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_SUCCESSFUL'
  | 'UPLOAD_PROCESSING'
  | 'UPLOAD_COMPLETED'
  | 'UPLOAD_FAILED';

export interface UploadPayment {
  id: string;
  paymentReference: string;
  providerTransactionId?: string;
  userId: string;
  userEmail?: string;
  uploadId: string;
  uploadType: 'song' | 'video';
  title?: string;
  amount: number;
  currency: 'ZMW';
  paymentMethod: MobileMoneyNetwork;
  phoneNumber: string;
  status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
  workflowStatus?: PaymentUploadWorkflowStatus;
  failureReason?: string;
  statusMessage?: string;
  uploadAuthProof?: string;
  contentId?: string;
  uploadProgress?: number;
  mediaError?: string;
  consumedByMedia?: boolean;
  mediaProcessingFailed?: boolean;
  verifiedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RouteNotePaymentStatus =
  | 'pending'
  | 'paid'
  | 'insufficient_funds'
  | 'declined'
  | 'cancelled'
  | 'timeout'
  | 'failed';

export interface RouteNoteAccessRecord {
  id: string;
  userId: string;
  artistId: string;
  paymentId?: string;
  amount: number;
  currency: string;
  paymentReference: string;
  paymentStatus: 'unpaid' | 'pending' | 'paid' | 'failed' | 'cancelled' | 'timeout' | 'admin_grant';
  paymentMethod?: string;
  providerTransactionId?: string;
  userEmail?: string;
  displayName?: string;
  accessGranted: boolean;
  accessGrantedAt?: string;
  revokedAt?: string;
  grantedBy?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RouteNoteTransactionRecord {
  id: string;
  paymentReference: string;
  userId: string;
  artistId: string;
  userEmail: string;
  displayName: string;
  purpose: string;
  description: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  phoneNumber: string;
  status: RouteNotePaymentStatus;
  providerTransactionId?: string;
  checkoutUrl?: string;
  failureReason?: string;
  statusMessage?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RouteNoteStatusResponse {
  accessState: 'VERIFIED' | 'PENDING' | 'UNPAID';
  statusLabel: string;
  accessGranted: boolean;
  isAdminFree?: boolean;
  feeZmw: number;
  currency: string;
  portalUrl: string;
  entitlement: RouteNoteAccessRecord | null;
  pendingTransaction: RouteNoteTransactionRecord | null;
  transactions: RouteNoteTransactionRecord[];
}

export interface RouteNoteAdminOverview {
  nativeTableConnected: boolean;
  feeZmw: number;
  summary: {
    totalUnlockedArtists: number;
    totalPaidPayments: number;
    totalRevenueZmw: number;
    pendingTransactions: number;
    failedTransactions: number;
    manualGrants: number;
  };
  entitlements: RouteNoteAccessRecord[];
  transactions: RouteNoteTransactionRecord[];
}

export interface LipilaTransactionRecord {
  paymentReference: string;
  uploadId: string;
  userId: string;
  userEmail?: string;
  uploadType: 'song' | 'video';
  title?: string;
  amount: number;
  currency: 'ZMW';
  network: MobileMoneyNetwork;
  phoneNumber: string;
  status: 'initiated' | 'pending' | 'paid' | 'failed' | 'insufficient_funds' | 'cancelled' | 'declined' | 'timeout';
  workflowStatus?: PaymentUploadWorkflowStatus;
  providerTransactionId?: string;
  merchantAccount?: string;
  merchantInstructions?: string;
  failureCode?: string;
  failureReason?: string;
  contentId?: string;
  uploadProgress?: number;
  consumedByMedia?: boolean;
  mediaProcessingFailed?: boolean;
  mediaError?: string;
  createdAt?: string;
  updatedAt?: string;
  verifiedAt?: string;
  webhookEvents?: Array<{
    eventId: string;
    receivedAt: string;
    status: string;
    providerTransactionId?: string;
  }>;
}

export interface UploadProcessingJob {
  id: string;
  userId: string;
  uploadId: string;
  uploadType: 'song' | 'video';
  title?: string;
  paymentReference?: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  message?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  type: 'subscription' | 'song_publish' | 'video_publish';
  trackId?: string;
  amount: number;
  currency: string;
  method: string;
  accountRef: string;
  gatewayRef?: string;
  status: 'pending' | 'verified' | 'failed' | 'refunded';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WithdrawalRequest {
  id: string;
  artistId: string;
  artistName: string;
  amount: number;
  currency: string;
  method: 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Kwacha' | 'Bank Transfer';
  accountDetails: string;
  status: 'pending' | 'processing' | 'paid' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'follow' | 'like' | 'comment' | 'reply' | 'share' | 'release' | 'payment' | 'withdrawal' | 'podcast' | 'video_upload' | 'system';
  read: boolean;
  createdAt?: unknown;
}

export interface OfficialYouTubeStatus {
  connected: boolean;
  channelVerified: boolean;
  channelId?: string;
  channelHandle: string;
  oauthClientId?: string;
  channelTitle?: string;
  avatarUrl?: string;
  subscriberCount?: number;
  videoCount?: number;
  verifiedAt?: string;
  connectedByEmail?: string;
}

export interface SiteMetrics {
  id?: string;
  totalViews: number;
  dailyViews: number;
  yesterdayViews?: number;
  weeklyViews?: number;
  monthlyViews?: number;
  registeredVisitors?: number;
  uniqueVisitors?: number;
  appCreatorConnectedDevices?: number;
  persistence?: string;
  dayKey: string;
  activeVisitors?: number;
  updatedAt?: unknown;
}

export interface AdminSettings {
  songPublishFeeZmw: number;
  videoPublishFeeZmw?: number;
  albumPublishFeeZmw?: number;
  distributionFeeZmw?: number;
  annualPlanFeeZmw: number;
  platformCommissionPct: number;
  adsterraPopunderUrl?: string;
  appName?: string;
  appDescription?: string;
  logoUrl?: string;
  faviconUrl?: string;
  heroBannerUrl?: string;
  backgroundImageUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  announcementText?: string;
  homepageSections?: HomepageSectionConfig[];
  navLabels?: Record<string, string>;
  officialYouTubeStatus?: OfficialYouTubeStatus;
  autoPublishYouTube?: boolean;
  lipilaEnabled?: boolean;
  lipilaPublicConfig?: Record<string, unknown>;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  allowRegistrations?: boolean;
  allowSongUploads?: boolean;
  allowVideoUploads?: boolean;
  allowFeedPosts?: boolean;
  allowComments?: boolean;
  requireUploadFee?: boolean;
  defaultDownloadsEnabled?: boolean;
  enableYouTubeDiscovery?: boolean;
  showSiteViewsCounter?: boolean;
  showHeroBanner?: boolean;
  showMostViewedHome?: boolean;
  seoMetaTitle?: string;
  seoMetaDescription?: string;
  seoKeywords?: string;
  socialLinks?: {
    website?: string;
    youtube?: string;
    instagram?: string;
    facebook?: string;
    tiktok?: string;
    whatsapp?: string;
    helpEnabled?: boolean;
    helpLabel?: string;
    helpMessage?: string;
  };
  googleAdSenseClientId?: string;
  adsterraPublisherId?: string;
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  youtubeSyncVersion?: number;
  playerBrandName?: string;
  playerLogoUrl?: string;
  playerPrimaryColor?: string;
  playerAccentColor?: string;
  playerAutoplayDefault?: boolean;
  playerDefaultDownloadsEnabled?: boolean;
  playerShowDownloadMenu?: boolean;
  playerShowHomeSection?: boolean;
  playerRecommendationCategories?: string[];
  updatedAt?: unknown;
}

export interface AdminRecord {
  uid: string;
  email?: string;
  addedBy?: string;
  createdAt?: unknown;
}

export interface SocialConnection {
  userId: string;
  platform: 'Facebook' | 'TikTok' | 'Spotify' | 'Boomplay' | 'YouTube';
  accountName?: string;
  status: 'not_configured' | 'pending_approval' | 'connected' | 'disconnected';
  publishingSupported: boolean;
  updatedAt?: unknown;
}

export interface IntegrationStatus {
  lipila: { configured: boolean; enabled?: boolean; provider: string; merchantChatId?: string; verificationMode?: string };
  youtube: { oauthClientConfigured: boolean; apiKeyConfigured: boolean; autoPublishEnabled?: boolean };
  officialYouTube?: {
    connected: boolean;
    channelVerified: boolean;
    channelHandle: string;
    channelTitle: string;
    autoPublishEnabled?: boolean;
  };
  facebook: { configured: boolean };
  tiktok: { configured: boolean };
  spotify: { configured: boolean; note?: string };
  boomplay: { configured: boolean };
  adsterra: { configured: boolean; publisherId?: string };
}

export interface AdsterraDomainItem {
  id: number;
  title: string;
}

export interface AdsterraAvailablePlacement {
  id: number;
  domainId: number;
  domainTitle?: string;
  title: string;
  alias?: string;
  directUrl?: string;
}

export interface AdsterraDailyStat {
  date: string; // YYYY-MM-DD
  label: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraMonthlyStat {
  month: string;
  label: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraDomainStat {
  domainId: number;
  domainTitle: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
  isPrimaryZedvevo: boolean;
}

export interface AdsterraPlacementStat {
  placementId: number;
  domainId?: number;
  domainTitle?: string;
  title: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraWeeklyStat {
  weekStart: string;
  weekEnd: string;
  label: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraAccountFinancials {
  balanceSupported: boolean;
  paymentHistorySupported: boolean;
  portalSnapshotConfigured?: boolean;
  confirmedBalanceUsd?: number | null;
  balanceAsOfDate?: string;
  accruedSinceSnapshotUsd?: number | null;
  balanceUpdatedAt?: string;
  currentBalance: number | null;
  pendingPayments: number | null;
  paidWithdrawalsTotal: number | null;
  remainingPayableBalance: number | null;
  portalUrl: string;
  note: string;
}

export interface AdsterraCountryStat {
  country: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraRangeSummary {
  startDate: string;
  finishDate: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraLiveStatsPayload {
  configured: boolean;
  connected: boolean;
  connectionStatus?: 'connected' | 'failed' | 'not_configured';
  publisherId: string;
  currency: 'USD';
  balanceNote: string;
  accountFinancials?: AdsterraAccountFinancials;
  error?: string;
  fetchedAt: string;
  lastSyncedAt?: string;
  dbLastUpdateTime?: string;
  dbDateTime?: string;
  selectedDomainId: number | null;
  selectedPlacementId?: number | null;
  countrySupported?: boolean;
  countryNote?: string;
  range?: AdsterraRangeSummary;
  summary: {
    estimatedTotalEarnings: number;
    lifetimeImpressions?: number;
    lifetimeClicks?: number;
    lifetimeRangeStart?: string;
    previousYearEarnings: number;
    last12MonthsEarnings: number;
    last12MonthsImpressions: number;
    last12MonthsClicks: number;
    last12MonthsCpm?: number;
    last12MonthsCtr?: number;
    thisMonthEarnings: number;
    thisMonthImpressions: number;
    thisMonthClicks: number;
    thisMonthCpm: number;
    thisMonthCtr: number;
    lastMonthEarnings: number;
    lastMonthImpressions?: number;
    lastMonthClicks?: number;
    lastMonthCpm?: number;
    lastMonthCtr?: number;
    last7DaysEarnings?: number;
    last7DaysImpressions?: number;
    last7DaysClicks?: number;
    last7DaysCpm?: number;
    last7DaysCtr?: number;
    last30DaysEarnings?: number;
    last30DaysImpressions?: number;
    last30DaysClicks?: number;
    last30DaysCpm?: number;
    last30DaysCtr?: number;
    todayEarnings: number;
    todayImpressions: number;
    todayClicks: number;
    todayCpm: number;
    todayCtr?: number;
    yesterdayEarnings: number;
    yesterdayImpressions?: number;
    yesterdayClicks?: number;
    zedvevoDomainEarnings12m: number;
    zedvevoDomainImpressions12m: number;
    zedvevoDomainClicks12m: number;
    zedvevoDomainThisMonthEarnings: number;
  };
  dailyBreakdown?: AdsterraDailyStat[];
  weeklyBreakdown?: AdsterraWeeklyStat[];
  monthlyBreakdown: AdsterraMonthlyStat[];
  domains: AdsterraDomainStat[];
  placements: AdsterraPlacementStat[];
  countryBreakdown?: AdsterraCountryStat[];
  availableDomains: AdsterraDomainItem[];
  availablePlacements?: AdsterraAvailablePlacement[];
}

export interface ContentVersionSnapshot {
  id: string;
  entityType: 'song' | 'artist';
  entityId: string;
  entityLabel: string;
  editedByEmail: string;
  editedByUid: string;
  savedAt: string;
  changedFields: string[];
  previous: Record<string, unknown>;
  updated: Record<string, unknown>;
}

export interface YouTubeChannelVideo {
  youtubeId: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  channelTitle: string;
  publishedAt: string;
  duration: string;
  viewCount: number;
  likeCount: number;
  privacyStatus: string;
}

export type AwardsCampaignStatus = 'draft' | 'active' | 'paused' | 'closed';
export type AwardNomineeStatus = 'pending_payment' | 'pending_review' | 'approved' | 'rejected' | 'suspended';

export interface AwardsCampaign {
  id: string;
  title: string;
  description?: string;
  bannerUrl?: string;
  status: AwardsCampaignStatus;
  registrationEnabled?: boolean;
  nominationFeeZmw: number;
  votePriceZmw: number;
  freeNominations?: boolean;
  freeVoting?: boolean;
  resultsPublished?: boolean;
  startDate?: string;
  endDate?: string;
  totalVotes?: number;
  totalNominees?: number;
  nominationRevenueZmw?: number;
  votingRevenueZmw?: number;
  totalRevenueZmw?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AwardCategory {
  id: string;
  campaignId: string;
  name: string;
  description?: string;
  sortOrder?: number;
  nominationFeeZmw?: number;
  votePriceZmw?: number;
  freeNomination?: boolean;
  freeVoting?: boolean;
  winnerNomineeId?: string;
  nomineeCount?: number;
  totalVotes?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AwardNominee {
  id: string;
  campaignId: string;
  categoryId: string;
  name: string;
  bio?: string;
  photoUrl?: string;
  promoImageUrl?: string;
  location?: string;
  phoneNumber?: string;
  email?: string;
  socialLinks?: {
    facebook?: string;
    instagram?: string;
    tiktok?: string;
    youtube?: string;
    x?: string;
    website?: string;
  };
  status: AwardNomineeStatus;
  paymentStatus?: string;
  registrationReference?: string;
  amountPaidZmw?: number;
  voteCount: number;
  ledgerBonusVotes?: number;
  source?: string;
  isWinner?: boolean;
  submittedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AwardRegistration {
  id: string;
  paymentReference: string;
  providerTransactionId?: string;
  nomineeId?: string;
  campaignId: string;
  campaignTitle?: string;
  categoryId: string;
  categoryName?: string;
  fullName: string;
  phoneNumber: string;
  email?: string;
  bio?: string;
  photoUrl?: string;
  promoImageUrl?: string;
  location?: string;
  socialLinks?: Record<string, string>;
  amount: number;
  currency: string;
  paymentMethod?: string;
  status: string;
  paymentStatus?: string;
  fulfilled?: boolean;
  statusMessage?: string;
  verifiedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AwardVote {
  id: string;
  paymentReference: string;
  providerTransactionId?: string;
  campaignId: string;
  campaignTitle?: string;
  categoryId: string;
  categoryName?: string;
  nomineeId: string;
  nomineeName?: string;
  voteQuantity: number;
  unitPriceZmw: number;
  amountPaidZmw: number;
  currency: string;
  paymentMethod: string;
  maskedPhone?: string;
  voterName?: string;
  status: string;
  verifiedAt?: string;
  createdAt?: unknown;
}

export interface AwardTransaction {
  id: string;
  paymentReference: string;
  providerTransactionId?: string;
  kind: 'nomination' | 'vote';
  campaignId: string;
  campaignTitle?: string;
  categoryId?: string;
  categoryName?: string;
  nomineeId?: string;
  nomineeName?: string;
  voteQuantity?: number;
  unitPriceZmw?: number;
  amount: number;
  currency: string;
  paymentMethod?: string;
  phoneNumber?: string;
  status: string;
  fulfilled?: boolean;
  statusMessage?: string;
  verifiedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AwardWebhookEvent {
  id: string;
  dedupeKey?: string;
  paymentReference: string;
  providerTransactionId?: string;
  eventType: string;
  status: string;
  kind?: string;
  verified?: boolean;
  receivedAt?: string;
}

export interface AwardSettings {
  id: 'global';
  defaultNominationFeeZmw: number;
  defaultVotePriceZmw: number;
  currency: 'ZMW';
  allowFreeNominationsDefault?: boolean;
  allowFreeVotingDefault?: boolean;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface AwardReceipt {
  paymentReference: string;
  kind: 'nomination' | 'vote';
  campaignId: string;
  campaignTitle: string;
  categoryId: string;
  categoryName: string;
  nomineeId: string;
  nomineeName: string;
  voteQuantity?: number;
  amount: number;
  currency: string;
  paymentMethod: string;
  maskedPhone?: string;
  providerTransactionId?: string;
  status: string;
  verifiedAt?: string;
}

