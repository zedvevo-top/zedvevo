import React, { useState, useEffect, useRef } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import {
  Crown,
  Upload,
  Music,
  Video,
  TrendingUp,
  Settings,
  CheckCircle2,
  Play,
  Disc,
  Disc3,
  Edit3,
  Trash2,
  ShieldCheck,
  Clock,
  Sparkles,
  BarChart3,
  ListMusic,
  Plus,
  Eye,
  Mail,
  X,
  AlertCircle,
  Users,
  History,
  Receipt,
  RefreshCw,
  LogIn,
  UserPlus,
  KeyRound,
  Lock,
  Building2,
  Image as ImageIcon,
  Send,
  UploadCloud,
} from 'lucide-react';
import { useZedvevo, toMillis, buildPublicShareUrl, makeContentSlug, getEffectiveUploadFee } from '../../context/ZedvevoContext';
import { savePostUploadShareCard, triggerPostSaveRefresh } from '../../utils/refreshHelper';
import { formatReleasedAgo } from '../../utils/relativeTime';
import {
  uploadDeviceFile,
  readMediaDuration,
  processTrackJingle,
  consumeVideoPaymentProof,
  processMediaThumbnailApi,
  isRetryableUploadError,
  formatFriendlyUploadError,
  materializePickedFile,
  updateLipilaUploadStageApi,
  fetchMyLipilaTransactionsApi,
  fetchSongUploadPipelineApi,
  retrySongPublishJobApi,
  pollLipilaPaymentStatusApi,
  MyLipilaTransactionItem,
  SongPipelineItem,
} from '../../services/uploadService';
import { AccountRole, ArtistMembershipRecord, MusicTrack, PublicProfile, VideoItem, YouTubeChannelVideo } from '../../types';
import { extractVideoThumbnailFile } from '../../utils/mediaMetadata';
import { FailedUploadPaymentInfo, PaymentModal, VerifiedUploadPaymentProof } from '../PaymentModal';
import { ArtistMembershipBanner } from '../ArtistMembershipBanner';
import { MembershipPaymentModal } from '../MembershipPaymentModal';
import { fetchMyMembershipApi } from '../../services/membershipService';
import { SmartImage } from '../SmartImage';
import { AlbumStudioPanel } from '../album/AlbumStudioPanel';
import heroStudioImg from '../../assets/images/hero_zedvevo_studio_1797167435758.jpg';
import {
  formatCompactMetric,
  formatFollowersMetric,
  formatLikesMetric,
  formatViewsMetric,
} from '../../utils/formatMetrics';

export type StudioTab =
  | 'overview'
  | 'upload_music'
  | 'upload_video'
  | 'creator_posts'
  | 'label_roster'
  | 'my_music'
  | 'albums'
  | 'my_videos'
  | 'followers'
  | 'settings'
  | 'upload_history'
  | 'payment_history'
  | 'monetization';

interface ArtistDashboardProps {
  setActiveTab?: (tab: string) => void;
  defaultTab?: StudioTab;
}

function newUploadSessionId(prefix: 'song' | 'video'): string {
  return `upl_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const ArtistDashboard: React.FC<ArtistDashboardProps> = ({ setActiveTab: navigateAppTab, defaultTab }) => {
  const {
    firebaseUser,
    currentProfile,
    profiles,
    tracks,
    feedPosts,
    myTracks,
    myAlbums,
    myPlaylists,
    myVideos: contextMyVideos,
    videos,
    audioProcessingJobs,
    youtubeUploadJobs,
    youtubeUploadHistory,
    uploadRecords,
    uploadPayments,
    uploadProcessingJobs,
    jingleSettings,
    openAuthModal,
    sendPasswordReset,
    updateMyAccountRole,
    updateMyProfile,
    changeUserEmailSecurely,
    fetchProfileFollowers,
    fetchProfileFollowing,
    toggleFollowArtist,
    followedArtistIds,
    uploadTrackRecord,
    updateTrackDetails,
    createAlbum,
    deleteAlbum,
    createPlaylist,
    deletePlaylist,
    uploadVideoRecord,
    updateVideoDetails,
    uploadToCentralZedvevo,
    createUploadRecord,
    saveUploadProcessingJob,
    createFeedPost,
    labelAddManagedArtist,
    labelRemoveManagedArtist,
    openVideoInPlayer,
    playTrack,
    adminSettings,
    isAdmin,
  } = useZedvevo();

  const [studioTab, setStudioTab] = useState<StudioTab>(
    defaultTab
      ? defaultTab
      : currentProfile?.role === 'creator'
        ? 'upload_video'
        : currentProfile?.role === 'label'
          ? 'label_roster'
          : currentProfile?.role === 'influencer'
            ? 'creator_posts'
            : 'overview'
  );

  useEffect(() => {
    if (defaultTab) {
      setStudioTab(defaultTab);
      return;
    }
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('albumRef')) {
      setStudioTab('albums');
    }
  }, [defaultTab]);

  // 1-Year K250 Artist Membership state
  const [myMembership, setMyMembership] = useState<ArtistMembershipRecord | null>(null);
  const [membershipActive, setMembershipActive] = useState(false);
  const [freeArtworksRemaining, setFreeArtworksRemaining] = useState(0);
  const [showMembershipModal, setShowMembershipModal] = useState(false);

  const refreshMyMembership = async () => {
    if (!firebaseUser) {
      setMyMembership(null);
      setMembershipActive(false);
      setFreeArtworksRemaining(0);
      return;
    }
    try {
      const res = await fetchMyMembershipApi();
      setMyMembership(res.membership);
      setMembershipActive(Boolean(res.active));
      setFreeArtworksRemaining(res.freeArtworksRemaining || 0);
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    void refreshMyMembership();
  }, [firebaseUser?.uid]);

  const annualMembershipFeeZmw =
    Number.isFinite(Number(adminSettings.annualPlanFeeZmw)) && Number(adminSettings.annualPlanFeeZmw) > 0
      ? Number(adminSettings.annualPlanFeeZmw)
      : 250;

  const songFeeZmw = isAdmin || membershipActive ? 0 : getEffectiveUploadFee(adminSettings, 'song');
  const videoFeeZmw = isAdmin || membershipActive ? 0 : getEffectiveUploadFee(adminSettings, 'video');
  const albumFeeZmw =
    isAdmin || adminSettings.requireUploadFee === false
      ? 0
      : Number.isFinite(Number(adminSettings.albumPublishFeeZmw)) && Number(adminSettings.albumPublishFeeZmw) >= 0
        ? Number(adminSettings.albumPublishFeeZmw)
        : 75;

  // Payment Checkout Modal state
  const [activeCheckout, setActiveCheckout] = useState<{
    uploadType: 'song' | 'video';
    uploadId: string;
    title: string;
  } | null>(null);

  // Music device upload + K12 payment + FFmpeg jingle state
  const [songUploadId, setSongUploadId] = useState(() => newUploadSessionId('song'));
  const [verifiedSongProof, setVerifiedSongProof] = useState<VerifiedUploadPaymentProof | null>(null);
  const verifiedSongProofRef = useRef<VerifiedUploadPaymentProof | null>(null);
  verifiedSongProofRef.current = verifiedSongProof;
  const verifiedVideoProofRef = useRef<VerifiedUploadPaymentProof | null>(null);
  const runSongPublishRef = useRef<((proof: VerifiedUploadPaymentProof) => Promise<void>) | null>(null);
  const [songTitle, setSongTitle] = useState('');
  const [songArtistName, setSongArtistName] = useState('');
  const [songGenre, setSongGenre] = useState('Afro-Pop');
  const [songFeaturing, setSongFeaturing] = useState('');
  const [songProducer, setSongProducer] = useState('');
  const [songAlbumId, setSongAlbumId] = useState('');
  const [songAlbumName, setSongAlbumName] = useState('');
  const [songLyrics, setSongLyrics] = useState('');
  const [songDescription, setSongDescription] = useState('');
  const [downloadPermitted, setDownloadPermitted] = useState(true);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState('');
  const [copyrightOk, setCopyrightOk] = useState(false);
  const [publishNow, setPublishNow] = useState(true);
  const [musicProgress, setMusicProgress] = useState(0);
  const [musicStepLabel, setMusicStepLabel] = useState('');
  const [musicSubmitting, setMusicSubmitting] = useState(false);
  const [musicStatusMsg, setMusicStatusMsg] = useState<{ type: 'success' | 'warning'; text: string; canRetry?: boolean } | null>(null);

  // Edit Track Modal state
  const [editingTrack, setEditingTrack] = useState<MusicTrack | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editGenre, setEditGenre] = useState('Afro-Pop');
  const [editFeaturing, setEditFeaturing] = useState('');
  const [editProducer, setEditProducer] = useState('');
  const [editAlbumId, setEditAlbumId] = useState('');
  const [editAlbumName, setEditAlbumName] = useState('');
  const [editLyrics, setEditLyrics] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editDownloadPermitted, setEditDownloadPermitted] = useState(true);
  const [editIsPublished, setEditIsPublished] = useState(true);
  const [editCoverFile, setEditCoverFile] = useState<File | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  // Edit Video Modal state
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [editVideoTitle, setEditVideoTitle] = useState('');
  const [editVideoCategory, setEditVideoCategory] = useState<VideoItem['category']>('music');
  const [editVideoDescription, setEditVideoDescription] = useState('');
  const [editVideoIsPublished, setEditVideoIsPublished] = useState(true);
  const [editVideoThumbFile, setEditVideoThumbFile] = useState<File | null>(null);
  const [editVideoThumbPreview, setEditVideoThumbPreview] = useState('');
  const [editVideoSaving, setEditVideoSaving] = useState(false);

  // Album & Playlist Creation state
  const [albumTitle, setAlbumTitle] = useState('');
  const [albumGenre, setAlbumGenre] = useState('Afro-Pop');
  const [albumReleaseDate, setAlbumReleaseDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [albumDescription, setAlbumDescription] = useState('');
  const [albumCoverFile, setAlbumCoverFile] = useState<File | null>(null);
  const [albumSelectedTrackIds, setAlbumSelectedTrackIds] = useState<string[]>([]);
  const [albumSubmitting, setAlbumSubmitting] = useState(false);
  const [albumMsg, setAlbumMsg] = useState('');

  const [playlistTitle, setPlaylistTitle] = useState('');
  const [playlistDesc, setPlaylistDesc] = useState('');
  const [playlistPublic, setPlaylistPublic] = useState(true);
  const [playlistSelectedTracks, setPlaylistSelectedTracks] = useState<string[]>([]);
  const [playlistSubmitting, setPlaylistSubmitting] = useState(false);

  // Centralized Video Upload state + K12 payment
  const [videoUploadId, setVideoUploadId] = useState(() => newUploadSessionId('video'));
  const [verifiedVideoProof, setVerifiedVideoProof] = useState<VerifiedUploadPaymentProof | null>(null);
  const [videoSource, setVideoSource] = useState<'central_publish' | 'device'>('central_publish');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoArtistName, setVideoArtistName] = useState('');
  const [videoCategory, setVideoCategory] = useState<'music' | 'interview' | 'documentary' | 'short' | 'live'>('music');
  const [videoDescription, setVideoDescription] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbPreview, setThumbPreview] = useState('');
  const [privacyStatus, setPrivacyStatus] = useState<'public' | 'unlisted' | 'private'>('public');
  const [publishedVideoTarget, setPublishedVideoTarget] = useState<YouTubeChannelVideo | null>(null);
  const [publishedDirectVideoId, setPublishedDirectVideoId] = useState<string | null>(null);
  const [showAllFeedPosts, setShowAllFeedPosts] = useState(false);
  const [showAllUploadJobs, setShowAllUploadJobs] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoSubmitting, setVideoSubmitting] = useState(false);
  const [videoStatusMsg, setVideoStatusMsg] = useState<{ type: 'success' | 'warning'; text: string; canRetry?: boolean } | null>(null);

  // Followers tab data
  const [followersList, setFollowersList] = useState<PublicProfile[]>([]);
  const [followingList, setFollowingList] = useState<PublicProfile[]>([]);
  const [loadingFollowers, setLoadingFollowers] = useState(false);

  // Profile Settings & Preview state
  const [displayName, setDisplayName] = useState(currentProfile?.displayName || '');
  const [username, setUsername] = useState(currentProfile?.username || '');
  const [bio, setBio] = useState(currentProfile?.bio || '');
  const [country, setCountry] = useState(currentProfile?.country || '');
  const [city, setCity] = useState(currentProfile?.city || '');
  const [location, setLocation] = useState(currentProfile?.location || '');
  const [genre, setGenre] = useState(currentProfile?.genre || '');
  const [contactEmail, setContactEmail] = useState(currentProfile?.contactEmail || '');
  const [contactPhone, setContactPhone] = useState(currentProfile?.contactPhone || '');
  const [website, setWebsite] = useState(currentProfile?.socialLinks?.website || '');
  const [instagram, setInstagram] = useState(currentProfile?.socialLinks?.instagram || '');
  const [tiktok, setTiktok] = useState(currentProfile?.socialLinks?.tiktok || '');
  const [facebook, setFacebook] = useState(currentProfile?.socialLinks?.facebook || '');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState('');
  const [coverProfileFile, setCoverProfileFile] = useState<File | null>(null);
  const [coverProfilePreview, setCoverProfilePreview] = useState('');
  const [showProfilePreview, setShowProfilePreview] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');

  // Secure Account Email Change
  const [newAuthEmail, setNewAuthEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailMsg, setEmailMsg] = useState('');
  const [resetMsg, setResetMsg] = useState('');

  // Creator Photo / Post Quick Publisher
  const [postCaption, setPostCaption] = useState('');
  const [postMediaFile, setPostMediaFile] = useState<File | null>(null);
  const [postMediaPreview, setPostMediaPreview] = useState('');
  const [postTrackId, setPostTrackId] = useState('');
  const [postUploadPct, setPostUploadPct] = useState(0);
  const [postSubmitting, setPostSubmitting] = useState(false);
  const [postMsg, setPostMsg] = useState('');

  // Record Label Roster Search
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterBusyUid, setRosterBusyUid] = useState<string | null>(null);
  const [rosterMsg, setRosterMsg] = useState('');

  // Live draft snapshots + duplicate guard for instant post-payment publishing
  const inFlightProofRef = useRef<Set<string>>(new Set());
  const publishedProofRef = useRef<Set<string>>(new Set());
  const musicUploadAbortRef = useRef<AbortController | null>(null);
  const [serverMyPayments, setServerMyPayments] = useState<MyLipilaTransactionItem[]>([]);
  const [songPipelineItems, setSongPipelineItems] = useState<SongPipelineItem[]>([]);
  const [retryingPipelineRef, setRetryingPipelineRef] = useState<string | null>(null);
  const refreshSongPipeline = async () => {
    const res = await fetchSongUploadPipelineApi().catch(() => ({ items: [] as SongPipelineItem[], missingTable: false }));
    setSongPipelineItems(res.items);
  };
  const songDraftRef = useRef({
    songUploadId,
    songTitle,
    songArtistName,
    songGenre,
    songFeaturing,
    songProducer,
    songAlbumId,
    songAlbumName,
    songLyrics,
    songDescription,
    downloadPermitted,
    audioFile,
    coverFile,
    coverPreview,
    publishNow,
  });
  songDraftRef.current = {
    songUploadId,
    songTitle,
    songArtistName,
    songGenre,
    songFeaturing,
    songProducer,
    songAlbumId,
    songAlbumName,
    songLyrics,
    songDescription,
    downloadPermitted,
    audioFile,
    coverFile,
    coverPreview,
    publishNow,
  };

  const videoDraftRef = useRef({
    videoUploadId,
    videoSource,
    videoTitle,
    videoArtistName,
    videoCategory,
    videoDescription,
    videoFile,
    thumbFile,
    thumbPreview,
    privacyStatus,
  });
  videoDraftRef.current = {
    videoUploadId,
    videoSource,
    videoTitle,
    videoArtistName,
    videoCategory,
    videoDescription,
    videoFile,
    thumbFile,
    thumbPreview,
    privacyStatus,
  };

  useEffect(() => {
    if (currentProfile) {
      setDisplayName(currentProfile.displayName || '');
      setUsername(currentProfile.username || '');
      setBio(currentProfile.bio || '');
      setCountry(currentProfile.country || '');
      setCity(currentProfile.city || '');
      setLocation(currentProfile.location || '');
      setGenre(currentProfile.genre || '');
      setContactEmail(currentProfile.contactEmail || '');
      setContactPhone(currentProfile.contactPhone || '');
      setWebsite(currentProfile.socialLinks?.website || '');
      setInstagram(currentProfile.socialLinks?.instagram || '');
      setTiktok(currentProfile.socialLinks?.tiktok || '');
      setFacebook(currentProfile.socialLinks?.facebook || '');
    }
  }, [currentProfile]);

  useEffect(() => {
    if ((studioTab !== 'followers' && studioTab !== 'overview') || !currentProfile) return;
    let active = true;
    setLoadingFollowers(true);
    Promise.all([fetchProfileFollowers(currentProfile.uid), fetchProfileFollowing(currentProfile.uid)])
      .then(([flwrs, flwng]) => {
        if (!active) return;
        setFollowersList(flwrs);
        setFollowingList(flwng);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingFollowers(false);
      });
    return () => {
      active = false;
    };
  }, [studioTab, currentProfile?.uid]);

  // Recover verified paid uploads and real failure statuses from server/Supabase on mount and live SSE sync
  useEffect(() => {
    if (!firebaseUser) {
      setServerMyPayments([]);
      setSongPipelineItems([]);
      return;
    }
    let active = true;
    const applyLoadedList = (list: MyLipilaTransactionItem[]) => {
      if (!active || !Array.isArray(list)) return;
      setServerMyPayments((prev) => {
        const map = new Map(prev.map((item) => [item.paymentReference, item]));
        for (const item of list) {
          if (!item.paymentReference) continue;
          const ex = map.get(item.paymentReference);
          if (!ex) {
            map.set(item.paymentReference, item);
          } else {
            map.set(item.paymentReference, {
              ...ex,
              ...item,
              status: ex.status === 'paid' ? 'paid' : item.status,
              workflowStatus:
                ex.workflowStatus === 'UPLOAD_COMPLETED'
                  ? 'UPLOAD_COMPLETED'
                  : item.workflowStatus || ex.workflowStatus,
            });
          }
        }
        return Array.from(map.values());
      });
      // Immediately clear any in-memory verified proof if server/Lipila reports that transaction failed/cancelled
      for (const item of list) {
        if (['insufficient_funds', 'failed', 'declined', 'cancelled', 'timeout'].includes(item.status)) {
          setVerifiedSongProof((prev) => (prev?.paymentReference === item.paymentReference ? null : prev));
          setVerifiedVideoProof((prev) => (prev?.paymentReference === item.paymentReference ? null : prev));
        }
      }
    };
    const loadMine = () => {
      void fetchMyLipilaTransactionsApi().then(applyLoadedList);
      void fetchSongUploadPipelineApi().then((res) => {
        if (!active) return;
        setSongPipelineItems(res.items);
        for (const item of res.items) {
          if (item.paymentStatus === 'FAILED') {
            setVerifiedSongProof((prev) => (prev?.paymentReference === item.paymentReference ? null : prev));
          }
        }
      });
    };
    loadMine();

    // Auto-detect Lipila checkout result when returning from hosted Visa/Mastercard redirect (?paymentRef=...)
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      const returnRef = (qs.get('paymentRef') || '').trim();
      if (returnRef && (returnRef.startsWith('ZED-SONG-') || returnRef.startsWith('ZED-VIDEO-'))) {
        const targetUploadType: 'song' | 'video' = returnRef.startsWith('ZED-VIDEO-') ? 'video' : 'song';
        setStudioTab(targetUploadType === 'video' ? 'upload_video' : 'upload_music');
        void pollLipilaPaymentStatusApi(returnRef, { uploadType: targetUploadType })
          .then((res) => {
            if (!active) return;
            loadMine();
            if (res.status === 'paid' && res.uploadAuthToken) {
              const restored: VerifiedUploadPaymentProof = {
                uploadAuthToken: res.uploadAuthToken,
                paymentReference: res.paymentReference || returnRef,
                providerTransactionId: res.providerTransactionId || returnRef,
                uploadId:
                  targetUploadType === 'song'
                    ? songDraftRef.current.songUploadId
                    : videoDraftRef.current.videoUploadId,
                network: (res.method as VerifiedUploadPaymentProof['network']) || 'Visa / Mastercard',
                phoneNumber: '',
                amount: Number(res.amount ?? 0),
              };
              if (targetUploadType === 'song') {
                setVerifiedSongProof(restored);
                verifiedSongProofRef.current = restored;
                if (songDraftRef.current.audioFile && songDraftRef.current.coverFile) {
                  setMusicStatusMsg({
                    type: 'success',
                    text: `Payment verified (${restored.paymentReference})! Uploading & publishing your song automatically...`,
                  });
                  window.setTimeout(() => {
                    void runSongPublishRef.current?.(restored);
                  }, 150);
                } else {
                  setMusicStatusMsg({
                    type: 'success',
                    text: `Payment verified (${restored.paymentReference}). Because the browser reloaded, re-select your audio & cover artwork below — your song will publish without paying again.`,
                  });
                }
              } else {
                setVerifiedVideoProof(restored);
                setVideoStatusMsg({
                  type: 'success',
                  text: `Payment verified (${restored.paymentReference}). Select or confirm your video file below and tap Upload & Publish without paying again.`,
                });
              }
            } else if (
              ['insufficient_funds', 'failed', 'declined', 'cancelled', 'timeout'].includes(res.status)
            ) {
              const failReason =
                res.failureReason ||
                res.error ||
                res.message ||
                'Lipila declined or cancelled the payment. Upload rejected.';
              if (targetUploadType === 'song') {
                setVerifiedSongProof(null);
                setMusicStatusMsg({
                  type: 'warning',
                  canRetry: false,
                  text: `Upload rejected — Payment failed (${returnRef}): ${failReason}`,
                });
              } else {
                setVerifiedVideoProof(null);
                setVideoStatusMsg({
                  type: 'warning',
                  canRetry: false,
                  text: `Upload rejected — Payment failed (${returnRef}): ${failReason}`,
                });
              }
            }
          })
          .catch(() => {})
          .finally(() => {
            try {
              const nextUrl = new URL(window.location.href);
              nextUrl.searchParams.delete('paymentRef');
              window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}`);
            } catch {
              // Ignore history errors
            }
          });
      }
    }

    const onPaymentSync = (ev: Event) => {
      const rec = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (rec && typeof rec.paymentReference === 'string' && typeof rec.status === 'string') {
        if (['insufficient_funds', 'failed', 'declined', 'cancelled', 'timeout'].includes(rec.status)) {
          const ref = String(rec.paymentReference);
          setVerifiedSongProof((prev) => (prev?.paymentReference === ref ? null : prev));
          setVerifiedVideoProof((prev) => (prev?.paymentReference === ref ? null : prev));
        } else if (
          rec.status === 'paid' &&
          rec.uploadType === 'song' &&
          rec.uploadId === songDraftRef.current.songUploadId &&
          !rec.consumedByMedia &&
          !inFlightProofRef.current.has(String(rec.paymentReference)) &&
          !publishedProofRef.current.has(String(rec.paymentReference))
        ) {
          const ref = String(rec.paymentReference);
          void pollLipilaPaymentStatusApi(ref, { uploadType: 'song', uploadId: String(rec.uploadId || '') })
            .then((res) => {
              if (!active || res.status !== 'paid' || !res.uploadAuthToken) return;
              const proof: VerifiedUploadPaymentProof = {
                uploadAuthToken: res.uploadAuthToken,
                paymentReference: res.paymentReference || ref,
                providerTransactionId: res.providerTransactionId || ref,
                uploadId: String(rec.uploadId || songDraftRef.current.songUploadId),
                network: (res.method as VerifiedUploadPaymentProof['network']) || 'MTN Mobile Money',
                phoneNumber: '',
                amount: Number(res.amount ?? 0),
              };
              setVerifiedSongProof(proof);
              verifiedSongProofRef.current = proof;
              if (songDraftRef.current.audioFile && songDraftRef.current.coverFile) {
                void runSongPublishRef.current?.(proof);
              }
            })
            .catch(() => {});
        }
      }
      loadMine();
    };
    window.addEventListener('zedvevo:payment-sync', onPaymentSync);
    return () => {
      active = false;
      window.removeEventListener('zedvevo:payment-sync', onPaymentSync);
    };
  }, [firebaseUser?.uid]);

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-5">
        <div className="ios-card p-8 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-[#C8F900]/15 border border-[#C8F900]/30 text-[#C8F900] flex items-center justify-center mx-auto">
            <Crown className="w-8 h-8" />
          </div>
          <h2 className="font-display text-2xl font-extrabold text-white">Artist &amp; Creator Studio</h2>
          <p className="text-sm text-zinc-400">
            Sign in or register an Artist account to upload songs ({getEffectiveUploadFee(adminSettings, 'song') <= 0 ? 'Free' : `K${getEffectiveUploadFee(adminSettings, 'song')}`}), upload music videos ({getEffectiveUploadFee(adminSettings, 'video') <= 0 ? 'Free' : `K${getEffectiveUploadFee(adminSettings, 'video')}`}), manage albums, and grow your followers.
          </p>
          <div className="flex flex-wrap gap-2.5 justify-center pt-1">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="zed-btn-gold font-extrabold px-6 py-3 rounded-full text-xs inline-flex items-center gap-2 shadow-md transition-colors"
            >
              <LogIn className="w-4 h-4" /> Sign In
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('register')}
              className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold px-6 py-3 rounded-full text-xs inline-flex items-center gap-2 transition-colors"
            >
              <UserPlus className="w-4 h-4" /> Register as Artist
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!currentProfile) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="ios-card p-8 space-y-3">
          <RefreshCw className="w-8 h-8 text-[#C8F900] mx-auto animate-spin" />
          <h2 className="font-display text-lg font-extrabold text-white">Loading Studio...</h2>
          <p className="text-xs text-zinc-400">
            Preparing your Artist &amp; Creator Studio for <strong className="text-white">{firebaseUser.email}</strong>.
          </p>
        </div>
      </div>
    );
  }

  const isPasswordProvider = firebaseUser.providerData.some((p) => p.providerId === 'password');
  const isCreatorMode = currentProfile.role === 'creator';
  const myVideos = Array.from(
    new Map(
      [...contextMyVideos, ...videos.filter((v) => v.artistId === firebaseUser.uid)].map((v) => [v.id, v])
    ).values()
  ).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  const myUploadJobs = youtubeUploadJobs.filter((j) => j.artistId === firebaseUser.uid);
  const myUploadHistory = youtubeUploadHistory.filter((h) => h.artistId === firebaseUser.uid);
  const totalPlays = myTracks.reduce((acc, t) => acc + t.plays, 0);
  const totalLikes = myTracks.reduce((acc, t) => acc + t.likes, 0) + myVideos.reduce((acc, v) => acc + v.likes, 0);
  const totalDownloads = myTracks.reduce((acc, t) => acc + t.downloads, 0);
  const totalVideoViews = myVideos.reduce((acc, v) => acc + v.views, 0);
  const brandedCount = myTracks.filter((t) => t.jingleApplied && t.brandedAudioUrl).length;

  const openVideoInsideZedvevo = (target: { kind: 'zedvevo'; id: string } | { kind: 'youtube'; video: YouTubeChannelVideo }) => {
    openVideoInPlayer(target);
    if (navigateAppTab) {
      navigateAppTab('videos');
    }
  };

  // Step 4 Execution for Song Upload (uses verified K12 payment token or admin free bypass)
  const executeSongProcessingAndPublish = async (
    proof: VerifiedUploadPaymentProof | null,
    opts?: { adminDirect?: boolean }
  ) => {
    const adminFree = Boolean(opts?.adminDirect && isAdmin);
    if (!adminFree && (!proof || !proof.uploadAuthToken || !proof.paymentReference)) {
      setMusicSubmitting(false);
      setMusicStepLabel('');
      setMusicStatusMsg({
        type: 'warning',
        text: 'Payment must be verified before uploading your song. Complete payment first to publish.',
      });
      return;
    }
    const draft = songDraftRef.current;
    const titleSnap = draft.songTitle.trim();
    if (!draft.audioFile) {
      setMusicSubmitting(false);
      setMusicStepLabel('');
      setMusicStatusMsg({
        type: 'warning',
        text: proof?.paymentReference && !adminFree
          ? `Payment verified (Ref: ${proof.paymentReference} — you will NOT be charged again). Please re-select your audio file and tap Publish to complete your upload.`
          : 'Select your audio file before finalizing.',
      });
      return;
    }
    const uploadIdToUse = proof?.uploadId || draft.songUploadId;
    const lockKey = proof?.paymentReference || `admin_free_song_${uploadIdToUse}`;
    if (inFlightProofRef.current.has(lockKey) || publishedProofRef.current.has(lockKey)) {
      return;
    }
    inFlightProofRef.current.add(lockKey);

    const uploadAbort = new AbortController();
    musicUploadAbortRef.current = uploadAbort;

    setMusicSubmitting(true);
    setMusicStatusMsg(null);
    setMusicProgress(8);
    setMusicStepLabel(
      adminFree
        ? 'Admin free upload verified! Generating artwork variants & uploading audio...'
        : 'Payment verified! Generating artwork variants & uploading audio...'
    );

    try {
      if (proof?.paymentReference && !adminFree) {
        void updateLipilaUploadStageApi({
          paymentReference: proof.paymentReference,
          uploadAuthToken: proof.uploadAuthToken,
          stage: 'UPLOAD_PROCESSING',
          progress: 10,
          title: titleSnap,
        });
      }
      void createUploadRecord({
        id: uploadIdToUse,
        uploadType: 'song',
        title: titleSnap,
        status: 'processing',
        paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
      }).catch(() => {});

      const durationInfo = await readMediaDuration(draft.audioFile, 'audio');
      const coverToUpload: File | null = draft.coverFile;
      if (!coverToUpload) {
        throw new Error('Song cover artwork is required. Please attach a valid JPG, PNG, or WebP image before publishing.');
      }
      if (!coverToUpload.type.startsWith('image/')) {
        throw new Error('Invalid cover artwork file type. Please upload a JPG, PNG, or WebP image.');
      }
      if (coverToUpload.size > 15 * 1024 * 1024) {
        throw new Error('Cover artwork must be 15 MB or smaller.');
      }

      const uploadWithSafeRetry = async <T,>(
        label: string,
        fn: () => Promise<T>,
        maxRetries = 2
      ): Promise<T> => {
        let lastErr: unknown;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            return await fn();
          } catch (err) {
            lastErr = err;
            if (err instanceof Error && err.name === 'AbortError') throw err;
            if (!isRetryableUploadError(err) || attempt === maxRetries) throw err;
            const waitMs = 1500 * (attempt + 1);
            setMusicStepLabel(
              `Connection interrupted while ${label}. Retrying automatically (${attempt + 1}/${maxRetries}) — your payment stays verified...`
            );
            await new Promise((resolve) => window.setTimeout(resolve, waitMs));
          }
        }
        throw lastErr;
      };

      setMusicStepLabel('Uploading original cover artwork to cloud storage...');
      let uploadedCover: { url: string; supabaseUrl?: string };
      try {
        uploadedCover = await uploadWithSafeRetry('uploading artwork', () =>
          uploadDeviceFile(
            coverToUpload,
            (p) => setMusicProgress(8 + Math.round(p * 0.14)),
            {
              signal: uploadAbort.signal,
              onStatus: (st) => {
                if (st.message) setMusicStepLabel(st.message);
              },
            }
          )
        );
      } catch (coverErr) {
        if (coverErr instanceof Error && coverErr.name === 'AbortError') {
          throw coverErr;
        }
        const reason = coverErr instanceof Error ? coverErr.message : 'Storage upload failed.';
        throw new Error(`Cover artwork upload failed — song was not published. ${reason}`);
      }
      const rawCoverUrl = (uploadedCover.supabaseUrl || uploadedCover.url || '').trim();
      if (!rawCoverUrl || rawCoverUrl.includes('zedvevo-logo.svg') || rawCoverUrl.includes('zedvevo-og.png')) {
        throw new Error('Cover artwork could not be confirmed in storage — song was not published. Please retry uploading your image.');
      }

      setMusicProgress(24);
      setMusicStepLabel('Cover artwork stored! Generating sharing thumbnails while preserving original...');
      if (proof?.paymentReference && !adminFree) {
        void updateLipilaUploadStageApi({
          paymentReference: proof.paymentReference,
          uploadAuthToken: proof.uploadAuthToken,
          stage: 'UPLOAD_PROCESSING',
          progress: 25,
          title: titleSnap,
        });
      }
      const resolvedSongArtistName = draft.songArtistName.trim() || currentProfile.displayName;
      const processedArtwork = await processMediaThumbnailApi({
        mediaType: 'song',
        sourceImageUrl: rawCoverUrl,
        title: titleSnap,
        artistName: resolvedSongArtistName,
        genre: draft.songGenre,
      }).catch(() => null);

      const pickDurableVariant = (candidate?: string): string => {
        const c = (candidate || '').trim();
        if (!c) return rawCoverUrl;
        if (/^https?:\/\//i.test(rawCoverUrl) && !/^https?:\/\//i.test(c)) return rawCoverUrl;
        return c;
      };

      // Always preserve the exact uploaded artwork as coverUrl & originalCoverUrl
      const finalCoverUrl = rawCoverUrl;
      const finalOgImageUrl = pickDurableVariant(processedArtwork?.ogImageUrl);
      const finalMobileThumbUrl = pickDurableVariant(processedArtwork?.mobileThumbnailUrl);
      const finalVariants = processedArtwork?.thumbnailVariants
        ? {
            cover1000: rawCoverUrl,
            thumb1280: pickDurableVariant(processedArtwork.thumbnailVariants.thumb1280),
            og1200: pickDurableVariant(processedArtwork.thumbnailVariants.og1200),
            mobile480: pickDurableVariant(processedArtwork.thumbnailVariants.mobile480),
          }
        : undefined;

      setMusicStepLabel('Uploading original audio from device...');
      const uploadedAudio = await uploadWithSafeRetry('uploading audio', () =>
        uploadDeviceFile(
          draft.audioFile!,
          (p) => setMusicProgress(25 + Math.round(p * 0.45)),
          {
            signal: uploadAbort.signal,
            persistentRetry: true,
            onStatus: (st) => {
              if (st.message) setMusicStepLabel(st.message);
            },
          }
        )
      );
      const durableAudioUrl = (uploadedAudio.supabaseUrl || uploadedAudio.url || '').trim();

      setMusicStepLabel('Applying automatic Zedvevo audio jingle & publishing MP3...');
      setMusicProgress(75);
      if (proof?.paymentReference && !adminFree) {
        void updateLipilaUploadStageApi({
          paymentReference: proof.paymentReference,
          uploadAuthToken: proof.uploadAuthToken,
          stage: 'UPLOAD_PROCESSING',
          progress: 75,
          title: titleSnap,
        });
      }

      const selectedAlbumObj = myAlbums.find((a) => a.id === draft.songAlbumId);
      const resolvedAlbumName = selectedAlbumObj?.title || draft.songAlbumName.trim();

      let jingleRes: Awaited<ReturnType<typeof processTrackJingle>>;
      try {
        jingleRes = await processTrackJingle({
          originalAudioUrl: durableAudioUrl,
          coverUrl: finalCoverUrl,
          title: titleSnap,
          artistName: resolvedSongArtistName,
          album: resolvedAlbumName || undefined,
          jingleUrl: jingleSettings.jingleUrl || '',
          enabled: jingleSettings.enabled,
          position: jingleSettings.position || 'beginning',
          offsetSec: Number(jingleSettings.offsetSec || 0),
          volume: Number(jingleSettings.volume ?? 0.72),
          uploadAuthToken: proof?.uploadAuthToken,
          mode: adminFree ? 'admin_direct' : undefined,
          adminDirect: adminFree,
        });
      } catch (jingleErr) {
        const msg = jingleErr instanceof Error ? jingleErr.message : '';
        if (/payment|402/i.test(msg)) {
          throw jingleErr;
        }
        const activeJingle = jingleSettings.enabled && jingleSettings.jingleUrl ? jingleSettings.jingleUrl : '';
        jingleRes = {
          status: 'completed',
          jingleApplied: Boolean(activeJingle),
          jingleUrl: activeJingle,
          jingleTitle: jingleSettings.jingleName || 'Zedvevo Jingle',
          originalAudioUrl: durableAudioUrl,
          brandedAudioUrl: '',
          persisted: false,
          durationSec: durationInfo.seconds || 0,
          duration: durationInfo.formatted || '0:00',
          processingEngine: 'runtime_sequential',
          message: 'Track published cleanly using original Supabase audio.',
        };
      }

      setMusicProgress(95);
      setMusicStepLabel('Publishing release to catalog...');

      const durableBrandedUrl =
        jingleRes.brandedAudioUrl && jingleRes.persisted !== false ? jingleRes.brandedAudioUrl : undefined;

      const createdTrackId = await uploadTrackRecord({
        title: titleSnap,
        artistName: resolvedSongArtistName,
        genre: draft.songGenre,
        featuring: draft.songFeaturing,
        producer: draft.songProducer,
        album: resolvedAlbumName,
        albumId: draft.songAlbumId || undefined,
        duration: jingleRes.duration || durationInfo.formatted || '0:00',
        durationSec: jingleRes.durationSec || durationInfo.seconds || 0,
        coverUrl: finalCoverUrl,
        originalCoverUrl: rawCoverUrl,
        ogImageUrl: finalOgImageUrl,
        mobileThumbnailUrl: finalMobileThumbUrl,
        thumbnailVariants: finalVariants,
        audioUrl: durableBrandedUrl || durableAudioUrl,
        originalAudioUrl: durableAudioUrl,
        brandedAudioUrl: durableBrandedUrl,
        jingleApplied: jingleRes.jingleApplied,
        jingleStatus: jingleRes.status,
        downloadPermitted: draft.downloadPermitted,
        lyrics: draft.songLyrics,
        description: draft.songDescription,
        isPublished: draft.publishNow,
        uploadAuthToken: proof?.uploadAuthToken,
        paymentReference: proof?.paymentReference,
      });

      publishedProofRef.current.add(lockKey);
      const songFinishTasks: Array<Promise<unknown>> = [
        saveUploadProcessingJob({
          id: `job_${uploadIdToUse}`,
          uploadId: uploadIdToUse,
          uploadType: 'song',
          title: titleSnap,
          paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
          status: 'completed',
          message: jingleRes.jingleApplied
            ? 'Branded MP3 published successfully.'
            : 'Uploaded & published successfully.',
        }),
        createUploadRecord({
          id: uploadIdToUse,
          uploadType: 'song',
          title: titleSnap,
          status: 'published',
          paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
          contentId: createdTrackId,
        }),
      ];
      if (proof?.paymentReference && !adminFree) {
        songFinishTasks.push(
          updateLipilaUploadStageApi({
            paymentReference: proof.paymentReference,
            uploadAuthToken: proof.uploadAuthToken,
            stage: 'UPLOAD_COMPLETED',
            progress: 100,
            contentId: createdTrackId,
            title: titleSnap,
          })
        );
      }
      await Promise.allSettled(songFinishTasks);

      const storageSuffix =
        jingleRes.persisted === false
          ? ' Original audio is saved permanently to cloud storage; jingle plays automatically before the track.'
          : '';

      setMusicProgress(100);
      setMusicStepLabel('');
      setMusicStatusMsg({
        type: 'success',
        text: (adminFree || (proof && proof.amount <= 0)
          ? jingleRes.jingleApplied
            ? `"${titleSnap}" (Free Upload) published and mixed with the official Zedvevo jingle!`
            : `"${titleSnap}" (Free Upload) uploaded and published immediately!`
          : jingleRes.jingleApplied
            ? `"${titleSnap}" (Ref: ${proof?.paymentReference}) uploaded and mixed with the official Zedvevo jingle!`
            : `"${titleSnap}" (Ref: ${proof?.paymentReference}) uploaded and published immediately!`) + storageSuffix,
      });

      // Reset for next release
      setVerifiedSongProof(null);
      setSongUploadId(newUploadSessionId('song'));
      setSongTitle('');
      setSongArtistName('');
      setSongFeaturing('');
      setSongProducer('');
      setSongAlbumId('');
      setSongAlbumName('');
      setSongLyrics('');
      setSongDescription('');
      setAudioFile(null);
      setCoverFile(null);
      if (draft.coverPreview) URL.revokeObjectURL(draft.coverPreview);
      setCoverPreview('');
      setCopyrightOk(false);

      const songSlug = makeContentSlug(titleSnap, createdTrackId);
      const songShareUrl = buildPublicShareUrl('song', songSlug);
      savePostUploadShareCard({
        type: 'song',
        id: createdTrackId,
        slug: songSlug,
        title: titleSnap,
        artistName: resolvedSongArtistName,
        featuring: draft.songFeaturing.trim() || undefined,
        views: 0,
        imageUrl: finalOgImageUrl || finalCoverUrl,
        shareUrl: songShareUrl,
        publishedAt: new Date().toISOString(),
      });
      void refreshSongPipeline();
      triggerPostSaveRefresh({ delayMs: 900, redirectUrl: '/?tab=home&share_uploaded=1', forceReload: true });
    } catch (err) {
      inFlightProofRef.current.delete(lockKey);
      const isCancelled =
        err instanceof Error && (err.name === 'AbortError' || /cancelled by user/i.test(err.message));
      if (isCancelled) {
        setMusicStatusMsg({
          type: 'warning',
          canRetry: true,
          text: 'Upload paused/cancelled. Uploaded parts are saved — tap Retry Upload to resume where it stopped.',
        });
        return;
      }
      const retryable = isRetryableUploadError(err);
      const rawMsg = err instanceof Error ? err.message : 'Song processing failed.';
      const friendlyMsg = formatFriendlyUploadError(err, 'Song upload was interrupted. Tap Retry to try again.');
      if (proof?.paymentReference && !adminFree) {
        void updateLipilaUploadStageApi({
          paymentReference: proof.paymentReference,
          uploadAuthToken: proof.uploadAuthToken,
          stage: 'UPLOAD_FAILED',
          errorMessage: friendlyMsg,
          title: titleSnap,
        });
      }
      void createUploadRecord({
        id: uploadIdToUse,
        uploadType: 'song',
        title: titleSnap,
        status: 'failed',
        paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
        errorMessage: rawMsg,
      }).catch(() => {});
      void saveUploadProcessingJob({
        id: `job_${uploadIdToUse}`,
        uploadId: uploadIdToUse,
        uploadType: 'song',
        title: titleSnap,
        paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
        status: 'failed',
        message: friendlyMsg,
      }).catch(() => {});
      setMusicStatusMsg({
        type: 'warning',
        canRetry: retryable || adminFree || Boolean(proof),
        text: proof?.paymentReference && !adminFree
          ? `Payment verified (Ref: ${proof.paymentReference} — you will NOT be charged again). ${friendlyMsg}`
          : friendlyMsg,
      });
    } finally {
      if (musicUploadAbortRef.current === uploadAbort) {
        musicUploadAbortRef.current = null;
      }
      setMusicSubmitting(false);
      setMusicStepLabel('');
      void refreshSongPipeline();
    }
  };
  runSongPublishRef.current = (proof: VerifiedUploadPaymentProof) => executeSongProcessingAndPublish(proof);

  // Step 1 -> Step 2 Gate for Music Upload (Admins publish free without payment)
  const handleMusicUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMusicStatusMsg(null);
    if (adminSettings.allowSongUploads === false && !isAdmin) {
      setMusicStatusMsg({ type: 'warning', text: 'Song uploads are currently paused. Please try again later.' });
      return;
    }
    if (!songTitle.trim()) {
      setMusicStatusMsg({ type: 'warning', text: 'Please enter a song title.' });
      return;
    }
    if (!audioFile) {
      setMusicStatusMsg({ type: 'warning', text: 'Please select an audio file (MP3, WAV, FLAC, M4A) from your device.' });
      return;
    }
    if (!coverFile) {
      setMusicStatusMsg({
        type: 'warning',
        text: 'Please attach the song\'s real cover artwork (JPG, PNG, or WebP) before publishing. Songs cannot be published without artwork.',
      });
      return;
    }
    if (!coverFile.type.startsWith('image/')) {
      setMusicStatusMsg({ type: 'warning', text: 'Invalid cover artwork format. Please select a JPG, PNG, or WebP image.' });
      return;
    }
    if (coverFile.size > 15 * 1024 * 1024) {
      setMusicStatusMsg({ type: 'warning', text: 'Cover artwork must be 15 MB or smaller.' });
      return;
    }
    if (!copyrightOk) {
      setMusicStatusMsg({
        type: 'warning',
        text: isAdmin || songFeeZmw <= 0
          ? 'Please confirm copyright ownership before publishing.'
          : `You must confirm copyright ownership before proceeding to K${songFeeZmw} payment.`,
      });
      return;
    }

    if (isAdmin) {
      await executeSongProcessingAndPublish(null, { adminDirect: true });
      return;
    }

    if (verifiedSongProof && verifiedSongProof.uploadId === songUploadId) {
      await executeSongProcessingAndPublish(verifiedSongProof);
      return;
    }

    setActiveCheckout({
      uploadType: 'song',
      uploadId: songUploadId,
      title: songTitle.trim(),
    });
  };

  // Step 4 Execution for Video Upload (uses verified K12 payment token or admin free bypass)
  const executeVideoUploadAndPublish = async (
    proof: VerifiedUploadPaymentProof | null,
    opts?: { adminDirect?: boolean }
  ) => {
    const adminFree = Boolean(opts?.adminDirect && isAdmin);
    if (!adminFree && (!proof || !proof.uploadAuthToken || !proof.paymentReference)) {
      setVideoSubmitting(false);
      setVideoStatusMsg({
        type: 'warning',
        text: 'Payment must be verified before uploading your video. Complete payment first to publish.',
      });
      return;
    }
    const draft = videoDraftRef.current;
    const titleSnap = draft.videoTitle.trim();
    if (!draft.videoFile) {
      setVideoSubmitting(false);
      setVideoStatusMsg({
        type: 'warning',
        text: proof?.paymentReference && !adminFree
          ? `Payment verified (Ref: ${proof.paymentReference} — you will NOT be charged again). Please re-select your video file and tap Publish to complete your upload.`
          : 'Please select your video file before finalizing.',
      });
      return;
    }
    const uploadIdToUse = proof?.uploadId || draft.videoUploadId;
    const lockKey = proof?.paymentReference || `admin_free_video_${uploadIdToUse}`;
    if (inFlightProofRef.current.has(lockKey) || publishedProofRef.current.has(lockKey)) {
      return;
    }
    inFlightProofRef.current.add(lockKey);

    setVideoSubmitting(true);
    setVideoStatusMsg(null);
    setPublishedVideoTarget(null);
    setPublishedDirectVideoId(null);
    setVideoProgress(8);

    let savedVideoIdForShare = '';
    let savedVideoThumbForShare = '/assets/zedvevo-og.png';
    try {
      if (proof?.paymentReference && !adminFree) {
        void updateLipilaUploadStageApi({
          paymentReference: proof.paymentReference,
          uploadAuthToken: proof.uploadAuthToken,
          stage: 'UPLOAD_PROCESSING',
          progress: 10,
          title: titleSnap,
        });
      }
      void createUploadRecord({
        id: uploadIdToUse,
        uploadType: 'video',
        title: titleSnap,
        status: 'processing',
        paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
      }).catch(() => {});

      let thumbFileToUse: File | null = draft.thumbFile;
      if (!thumbFileToUse) {
        thumbFileToUse = await extractVideoThumbnailFile(draft.videoFile, titleSnap);
      }

      const resolvedVideoArtistName = draft.videoArtistName.trim() || currentProfile.displayName;
      if (draft.videoSource === 'central_publish') {
        let customThumbUrl: string | undefined;
        if (thumbFileToUse) {
          const uploadedThumb = await uploadDeviceFile(thumbFileToUse, (p) => setVideoProgress(8 + Math.round(p * 0.14)));
          customThumbUrl = uploadedThumb.url;
        }
        const dur = await readMediaDuration(draft.videoFile, 'video');
        const res = await uploadToCentralZedvevo({
          file: draft.videoFile,
          thumbnailFile: thumbFileToUse,
          title: titleSnap,
          artistName: resolvedVideoArtistName,
          description: draft.videoDescription,
          privacyStatus: draft.privacyStatus,
          category: draft.videoCategory,
          customThumbnailUrl: customThumbUrl,
          duration: dur.formatted || undefined,
          uploadAuthToken: proof?.uploadAuthToken,
          onProgress: (p) => setVideoProgress(22 + Math.round(p * 0.78)),
        });

        publishedProofRef.current.add(lockKey);
        const centralVideoTasks: Array<Promise<unknown>> = [
          saveUploadProcessingJob({
            id: `job_${uploadIdToUse}`,
            uploadId: uploadIdToUse,
            uploadType: 'video',
            title: res.title,
            paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
            status: 'completed',
            message: res.publishedAsDirectStream
              ? 'Live on Zedvevo Videos (queued for @ZedvevoVideos YouTube sync).'
              : `Published to Official Zedvevo Videos (${res.youtubeId}).`,
          }),
          createUploadRecord({
            id: uploadIdToUse,
            uploadType: 'video',
            title: res.title,
            status: 'published',
            paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
            contentId: res.videoId || res.youtubeId,
          }),
        ];
        if (proof?.paymentReference && !adminFree) {
          centralVideoTasks.push(
            updateLipilaUploadStageApi({
              paymentReference: proof.paymentReference,
              uploadAuthToken: proof.uploadAuthToken,
              stage: 'UPLOAD_COMPLETED',
              progress: 100,
              contentId: res.videoId || res.youtubeId,
              title: res.title || titleSnap,
            })
          );
        }
        await Promise.allSettled(centralVideoTasks);

        setVideoProgress(100);
        savedVideoIdForShare = res.videoId || res.youtubeId || uploadIdToUse;
        savedVideoThumbForShare = customThumbUrl || res.thumbnailUrl || '/assets/zedvevo-og.png';
        if (res.publishedAsDirectStream && res.videoId) {
          setPublishedDirectVideoId(res.videoId);
          setVideoStatusMsg({
            type: 'success',
            text: adminFree || (proof && proof.amount <= 0)
              ? `"${res.title}" (Free Upload) is now live in Zedvevo Videos and queued for @ZedvevoVideos YouTube sync!`
              : `"${res.title}" (Ref: ${proof?.paymentReference}) is now live in Zedvevo Videos and queued for @ZedvevoVideos YouTube sync!`,
          });
        } else {
          setPublishedVideoTarget({
            youtubeId: res.youtubeId,
            title: res.title,
            description: draft.videoDescription,
            thumbnailUrl: customThumbUrl || res.thumbnailUrl,
            channelTitle: 'Zedvevo Videos',
            publishedAt: new Date().toISOString(),
            duration: dur.formatted || '',
            viewCount: 0,
            likeCount: 0,
            privacyStatus: res.privacyStatus,
          });
          setVideoStatusMsg({
            type: 'success',
            text: adminFree || (proof && proof.amount <= 0)
              ? `"${res.title}" (Free Upload) published to Official Zedvevo Videos!`
              : `"${res.title}" (Ref: ${proof?.paymentReference}) published to Official Zedvevo Videos!`,
          });
        }
      } else {
        let rawThumbUrl: string | undefined;
        if (thumbFileToUse) {
          const uploadedThumb = await uploadDeviceFile(thumbFileToUse, (p) => setVideoProgress(8 + Math.round(p * 0.16)));
          rawThumbUrl = uploadedThumb.url;
        }
        const dur = await readMediaDuration(draft.videoFile, 'video');
        const uploadedVid = await uploadDeviceFile(draft.videoFile, (p) => setVideoProgress(24 + Math.round(p * 0.62)));
        const processedThumb = await processMediaThumbnailApi({
          mediaType: 'video',
          sourceImageUrl: rawThumbUrl,
          sourceVideoUrl: uploadedVid.url,
          title: titleSnap,
          artistName: resolvedVideoArtistName,
          genre: draft.videoCategory,
        }).catch(() => null);
        const finalThumbUrl = processedThumb?.thumbnailUrl || rawThumbUrl || '/assets/zedvevo-og.png';
        const createdVidId = await uploadVideoRecord({
          title: titleSnap,
          artistName: resolvedVideoArtistName,
          thumbnailUrl: finalThumbUrl,
          ogImageUrl: processedThumb?.ogImageUrl,
          mobileThumbnailUrl: processedThumb?.mobileThumbnailUrl,
          thumbnailVariants: processedThumb?.thumbnailVariants,
          videoUrl: uploadedVid.url,
          sourceType: 'device',
          category: draft.videoCategory,
          duration: dur.formatted || undefined,
          description: draft.videoDescription,
          uploadAuthToken: proof?.uploadAuthToken,
          paymentReference: proof?.paymentReference,
        });
        if (!adminFree && proof?.uploadAuthToken) {
          await consumeVideoPaymentProof(proof.uploadAuthToken, createdVidId);
        }
        publishedProofRef.current.add(lockKey);

        const directVideoTasks: Array<Promise<unknown>> = [
          saveUploadProcessingJob({
            id: `job_${uploadIdToUse}`,
            uploadId: uploadIdToUse,
            uploadType: 'video',
            title: titleSnap,
            paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
            status: 'completed',
            message: 'Direct stream uploaded to Zedvevo Videos.',
          }),
          createUploadRecord({
            id: uploadIdToUse,
            uploadType: 'video',
            title: titleSnap,
            status: 'published',
            paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
            contentId: createdVidId,
          }),
        ];
        if (proof?.paymentReference && !adminFree) {
          directVideoTasks.push(
            updateLipilaUploadStageApi({
              paymentReference: proof.paymentReference,
              uploadAuthToken: proof.uploadAuthToken,
              stage: 'UPLOAD_COMPLETED',
              progress: 100,
              contentId: createdVidId,
              title: titleSnap,
            })
          );
        }
        await Promise.allSettled(directVideoTasks);

        setVideoProgress(100);
        savedVideoIdForShare = createdVidId;
        savedVideoThumbForShare = processedThumb?.ogImageUrl || finalThumbUrl || '/assets/zedvevo-og.png';
        setPublishedDirectVideoId(createdVidId);
        setVideoStatusMsg({
          type: 'success',
          text: adminFree || (proof && proof.amount <= 0)
            ? `"${titleSnap}" (Free Upload) is now live in Zedvevo Videos.`
            : `"${titleSnap}" (Ref: ${proof?.paymentReference}) is now live in Zedvevo Videos.`,
        });
      }

      // Reset for next video
      setVerifiedVideoProof(null);
      setVideoUploadId(newUploadSessionId('video'));
      setVideoTitle('');
      setVideoArtistName('');
      setVideoDescription('');
      setVideoFile(null);
      setThumbFile(null);
      if (draft.thumbPreview) URL.revokeObjectURL(draft.thumbPreview);
      setThumbPreview('');

      const vidContentId = savedVideoIdForShare || uploadIdToUse;
      const vidSlug = makeContentSlug(titleSnap, String(vidContentId));
      const vidShareUrl = buildPublicShareUrl('video', vidSlug);
      savePostUploadShareCard({
        type: 'video',
        id: String(vidContentId),
        slug: vidSlug,
        title: titleSnap,
        artistName: resolvedVideoArtistName,
        views: 0,
        imageUrl: savedVideoThumbForShare,
        shareUrl: vidShareUrl,
        publishedAt: new Date().toISOString(),
      });
      triggerPostSaveRefresh({ delayMs: 900, redirectUrl: '/?tab=home&share_uploaded=1', forceReload: true });
    } catch (err) {
      inFlightProofRef.current.delete(lockKey);
      const retryable = isRetryableUploadError(err);
      const rawMsg = err instanceof Error ? err.message : 'Video upload failed.';
      const friendlyMsg = formatFriendlyUploadError(err, 'Video upload was interrupted. Tap Retry to try again.');
      if (proof?.paymentReference && !adminFree) {
        void updateLipilaUploadStageApi({
          paymentReference: proof.paymentReference,
          uploadAuthToken: proof.uploadAuthToken,
          stage: 'UPLOAD_FAILED',
          errorMessage: friendlyMsg,
          title: titleSnap,
        });
      }
      void createUploadRecord({
        id: uploadIdToUse,
        uploadType: 'video',
        title: titleSnap,
        status: 'failed',
        paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
        errorMessage: rawMsg,
      }).catch(() => {});
      void saveUploadProcessingJob({
        id: `job_${uploadIdToUse}`,
        uploadId: uploadIdToUse,
        uploadType: 'video',
        title: titleSnap,
        paymentReference: proof?.paymentReference || (adminFree ? 'ADMIN_FREE' : undefined),
        status: 'failed',
        message: friendlyMsg,
      }).catch(() => {});
      setVideoStatusMsg({
        type: 'warning',
        canRetry: retryable || adminFree || Boolean(proof),
        text: proof?.paymentReference && !adminFree
          ? `Payment verified (Ref: ${proof.paymentReference} — you will NOT be charged again). ${friendlyMsg}`
          : friendlyMsg,
      });
    } finally {
      setVideoSubmitting(false);
    }
  };

  // Step 1 -> Step 2 Gate for Video Upload (Admins publish free without payment)
  const handleVideoUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVideoStatusMsg(null);
    setPublishedVideoTarget(null);

    if (adminSettings.allowVideoUploads === false && !isAdmin) {
      setVideoStatusMsg({ type: 'warning', text: 'Video uploads are currently paused. Please try again later.' });
      return;
    }

    if (!videoTitle.trim()) {
      setVideoStatusMsg({ type: 'warning', text: 'Please enter a video title.' });
      return;
    }
    if (!videoFile) {
      setVideoStatusMsg({ type: 'warning', text: 'Please select an MP4, MOV, or WEBM video file from your device.' });
      return;
    }

    if (isAdmin) {
      await executeVideoUploadAndPublish(null, { adminDirect: true });
      return;
    }

    if (verifiedVideoProof && verifiedVideoProof.uploadId === videoUploadId) {
      await executeVideoUploadAndPublish(verifiedVideoProof);
      return;
    }

    setActiveCheckout({
      uploadType: 'video',
      uploadId: videoUploadId,
      title: videoTitle.trim(),
    });
  };

  const handlePaymentFailed = (info: FailedUploadPaymentInfo) => {
    const refNote = info.paymentReference ? ` (Ref: ${info.paymentReference})` : '';
    const cancelNote = `Upload cancelled — Payment failed: ${info.reason}${refNote}. Your ${info.uploadType} was not published. Please resolve the payment issue and try again.`;
    if (info.uploadType === 'song') {
      if (verifiedSongProof?.uploadId === info.uploadId) {
        setVerifiedSongProof(null);
      }
      musicUploadAbortRef.current?.abort();
      setMusicSubmitting(false);
      setMusicProgress(0);
      setMusicStepLabel('');
      setMusicStatusMsg({
        type: 'warning',
        canRetry: false,
        text: cancelNote,
      });
    } else {
      if (verifiedVideoProof?.uploadId === info.uploadId) {
        setVerifiedVideoProof(null);
      }
      setVideoSubmitting(false);
      setVideoProgress(0);
      setVideoStatusMsg({
        type: 'warning',
        canRetry: false,
        text: cancelNote,
      });
    }
    void saveUploadProcessingJob({
      id: `job_${info.uploadId}`,
      uploadId: info.uploadId,
      uploadType: info.uploadType,
      title:
        info.uploadType === 'song'
          ? songDraftRef.current.songTitle.trim() || 'Untitled Song'
          : videoDraftRef.current.videoTitle.trim() || 'Untitled Video',
      paymentReference: info.paymentReference,
      status: 'failed',
      message: cancelNote,
    }).catch(() => {});
    void refreshSongPipeline();
  };

  const handleRetrySongPipelineItem = async (item: SongPipelineItem) => {
    if (item.paymentStatus !== 'SUCCESSFUL') return;
    setRetryingPipelineRef(item.paymentReference);
    try {
      const res = await retrySongPublishJobApi(item.paymentReference);
      if (!res.ok || !res.uploadAuthToken) {
        setMusicStatusMsg({
          type: 'warning',
          canRetry: false,
          text: res.error || 'Could not re-queue this paid song upload.',
        });
        return;
      }
      const restored: VerifiedUploadPaymentProof = {
        uploadAuthToken: res.uploadAuthToken,
        paymentReference: res.paymentReference || item.paymentReference,
        providerTransactionId: item.paymentReference,
        uploadId: res.uploadId || item.uploadId || songUploadId,
        network: 'MTN Mobile Money',
        phoneNumber: '',
        amount: Number(res.amount ?? item.amount ?? songFeeZmw),
      };
      if (res.uploadId) setSongUploadId(res.uploadId);
      if ((res.title || item.title) && !songTitle) setSongTitle(res.title || item.title || '');
      setVerifiedSongProof(restored);
      verifiedSongProofRef.current = restored;
      await refreshSongPipeline();
      if (songDraftRef.current.audioFile && songDraftRef.current.coverFile) {
        setMusicStatusMsg({
          type: 'success',
          text: `Payment verified (${restored.paymentReference}). Re-queued and publishing automatically without extra charge...`,
        });
        void executeSongProcessingAndPublish(restored);
      } else {
        setMusicStatusMsg({
          type: 'success',
          text: `Payment verified (${restored.paymentReference}) and re-queued! Re-select your audio file & cover artwork below, then tap Publish — you will NOT be charged again.`,
        });
      }
    } finally {
      setRetryingPipelineRef(null);
    }
  };

  const handlePaymentVerified = (proof: VerifiedUploadPaymentProof) => {
    const isSongProof =
      proof.uploadId === songDraftRef.current.songUploadId ||
      proof.uploadId === songUploadId ||
      proof.paymentReference.startsWith('ZED-SONG-') ||
      activeCheckout?.uploadType === 'song';
    const isVideoProof =
      proof.uploadId === videoDraftRef.current.videoUploadId ||
      proof.uploadId === videoUploadId ||
      proof.paymentReference.startsWith('ZED-VIDEO-') ||
      activeCheckout?.uploadType === 'video';
    if (isSongProof) {
      setStudioTab('upload_music');
      setVerifiedSongProof(proof);
      verifiedSongProofRef.current = proof;
      setMusicSubmitting(true);
      setMusicProgress(8);
      setMusicStepLabel('Payment verified! Starting song upload...');
      void executeSongProcessingAndPublish(proof);
    } else if (isVideoProof) {
      setStudioTab('upload_video');
      setVerifiedVideoProof(proof);
      verifiedVideoProofRef.current = proof;
      setVideoSubmitting(true);
      setVideoProgress(8);
      void executeVideoUploadAndPublish(proof);
    } else {
      setActiveCheckout(null);
    }
  };

  const openEditTrackModal = (track: MusicTrack) => {
    setEditingTrack(track);
    setEditTitle(track.title);
    setEditGenre(track.genre || 'Afro-Pop');
    setEditFeaturing(track.featuring || '');
    setEditProducer(track.producer || '');
    setEditAlbumId(track.albumId || '');
    setEditAlbumName(track.album || '');
    setEditLyrics(track.lyrics || '');
    setEditDescription(track.description || '');
    setEditDownloadPermitted(track.downloadPermitted !== false);
    setEditIsPublished(track.isPublished);
    setEditCoverFile(null);
  };

  const handleSaveTrackEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrack) return;
    setEditSaving(true);
    try {
      const nextTitleVal = editTitle.trim() || editingTrack.title;
      let nextCover = editingTrack.coverUrl;
      let nextOg = editingTrack.ogImageUrl;
      let nextMob = editingTrack.mobileThumbnailUrl;
      let nextVariants = editingTrack.thumbnailVariants;
      let nextOriginalCover = editingTrack.originalCoverUrl || editingTrack.coverUrl;
      if (editCoverFile) {
        if (!editCoverFile.type.startsWith('image/')) {
          throw new Error('Please select a valid image file (JPG, PNG, or WebP).');
        }
        if (editCoverFile.size > 15 * 1024 * 1024) {
          throw new Error('Cover artwork must be 15 MB or smaller.');
        }
        const uploaded = await uploadDeviceFile(editCoverFile);
        const uploadedUrl = (uploaded.supabaseUrl || uploaded.url || '').trim();
        if (!uploadedUrl || uploadedUrl.includes('zedvevo-logo.svg') || uploadedUrl.includes('zedvevo-og.png')) {
          throw new Error('Cover artwork upload failed. Existing artwork was kept.');
        }
        const processed = await processMediaThumbnailApi({
          mediaType: 'song',
          sourceImageUrl: uploadedUrl,
          title: nextTitleVal,
          artistName: editingTrack.artistName,
          genre: editGenre,
        }).catch(() => null);
        const pickDurableEditVariant = (candidate?: string): string => {
          const c = (candidate || '').trim();
          if (!c) return uploadedUrl;
          if (/^https?:\/\//i.test(uploadedUrl) && !/^https?:\/\//i.test(c)) return uploadedUrl;
          return c;
        };
        nextCover = uploadedUrl;
        nextOriginalCover = uploadedUrl;
        nextOg = pickDurableEditVariant(processed?.ogImageUrl);
        nextMob = pickDurableEditVariant(processed?.mobileThumbnailUrl);
        nextVariants = processed?.thumbnailVariants
          ? {
              cover1000: uploadedUrl,
              thumb1280: pickDurableEditVariant(processed.thumbnailVariants.thumb1280),
              og1200: pickDurableEditVariant(processed.thumbnailVariants.og1200),
              mobile480: pickDurableEditVariant(processed.thumbnailVariants.mobile480),
            }
          : undefined;
      }
      const chosenAlbum = myAlbums.find((a) => a.id === editAlbumId);
      await updateTrackDetails(editingTrack.id, {
        title: nextTitleVal,
        genre: editGenre,
        featuring: editFeaturing.trim(),
        producer: editProducer.trim(),
        albumId: editAlbumId || undefined,
        album: chosenAlbum?.title || editAlbumName.trim(),
        coverUrl: nextCover,
        originalCoverUrl: nextOriginalCover,
        ogImageUrl: nextOg,
        mobileThumbnailUrl: nextMob,
        thumbnailVariants: nextVariants,
        lyrics: editLyrics,
        description: editDescription,
        downloadPermitted: editDownloadPermitted,
        isPublished: editIsPublished,
      });
      setEditingTrack(null);
    } finally {
      setEditSaving(false);
    }
  };

  const openEditVideoModal = (vid: VideoItem) => {
    setEditingVideo(vid);
    setEditVideoTitle(vid.title);
    setEditVideoCategory(vid.category || 'music');
    setEditVideoDescription(vid.description || '');
    setEditVideoIsPublished(vid.isPublished !== false);
    setEditVideoThumbFile(null);
    if (editVideoThumbPreview) URL.revokeObjectURL(editVideoThumbPreview);
    setEditVideoThumbPreview('');
  };

  const handleSaveVideoEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVideo) return;
    setEditVideoSaving(true);
    try {
      const nextTitleVal = editVideoTitle.trim() || editingVideo.title;
      let nextThumb = editingVideo.thumbnailUrl;
      let nextOg = editingVideo.ogImageUrl;
      let nextMob = editingVideo.mobileThumbnailUrl;
      let nextVariants = editingVideo.thumbnailVariants;
      if (editVideoThumbFile) {
        const uploaded = await uploadDeviceFile(editVideoThumbFile);
        const processed = await processMediaThumbnailApi({
          mediaType: 'video',
          sourceImageUrl: uploaded.url,
          title: nextTitleVal,
          artistName: editingVideo.artistName || editingVideo.channelName,
          genre: editVideoCategory,
        }).catch(() => null);
        nextThumb = processed?.thumbnailUrl || uploaded.url;
        nextOg = processed?.ogImageUrl || nextThumb;
        nextMob = processed?.mobileThumbnailUrl || nextThumb;
        nextVariants = processed?.thumbnailVariants;
      }
      await updateVideoDetails(editingVideo.id, {
        title: nextTitleVal,
        category: editVideoCategory,
        description: editVideoDescription.trim(),
        isPublished: editVideoIsPublished,
        thumbnailUrl: nextThumb,
        ogImageUrl: nextOg,
        mobileThumbnailUrl: nextMob,
        thumbnailVariants: nextVariants,
      });
      setEditingVideo(null);
      if (editVideoThumbPreview) URL.revokeObjectURL(editVideoThumbPreview);
      setEditVideoThumbPreview('');
      setEditVideoThumbFile(null);
    } finally {
      setEditVideoSaving(false);
    }
  };

  const handleCreateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlbumMsg('');
    if (!albumTitle.trim()) {
      setAlbumMsg('Please provide an album title.');
      return;
    }
    setAlbumSubmitting(true);
    try {
      if (!albumCoverFile) {
        setAlbumMsg('Please attach real cover artwork (JPG, PNG, or WebP) before publishing the album.');
        setAlbumSubmitting(false);
        return;
      }
      const uploadedCover = await uploadDeviceFile(albumCoverFile);
      const rawCoverUrl = (uploadedCover.url || '').trim();
      if (!rawCoverUrl || rawCoverUrl.includes('zedvevo-logo.svg') || rawCoverUrl.includes('zedvevo-og.png')) {
        throw new Error('Album cover artwork upload failed. Please retry.');
      }
      const processed = await processMediaThumbnailApi({
        mediaType: 'album',
        sourceImageUrl: rawCoverUrl,
        title: albumTitle.trim(),
        artistName: currentProfile.displayName,
        genre: albumGenre,
      }).catch(() => null);
      const finalCoverUrl = rawCoverUrl;
      await createAlbum({
        title: albumTitle.trim(),
        coverUrl: finalCoverUrl,
        ogImageUrl: processed?.ogImageUrl || rawCoverUrl,
        mobileThumbnailUrl: processed?.mobileThumbnailUrl || rawCoverUrl,
        thumbnailVariants: processed?.thumbnailVariants
          ? { ...processed.thumbnailVariants, cover1000: rawCoverUrl }
          : undefined,
        genre: albumGenre,
        releaseDate: albumReleaseDate,
        description: albumDescription.trim(),
        trackIds: albumSelectedTrackIds,
        isPublished: true,
      });
      setAlbumTitle('');
      setAlbumDescription('');
      setAlbumCoverFile(null);
      setAlbumSelectedTrackIds([]);
      setAlbumMsg('Album published to Zedvevo!');
    } catch (err) {
      setAlbumMsg(err instanceof Error ? err.message : 'Failed to create album.');
    } finally {
      setAlbumSubmitting(false);
    }
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playlistTitle.trim()) return;
    setPlaylistSubmitting(true);
    try {
      await createPlaylist({
        title: playlistTitle.trim(),
        description: playlistDesc.trim(),
        trackIds: playlistSelectedTracks,
        isPublic: playlistPublic,
      });
      setPlaylistTitle('');
      setPlaylistDesc('');
      setPlaylistSelectedTracks([]);
      setAlbumMsg('Playlist created successfully!');
    } catch (err) {
      setAlbumMsg(err instanceof Error ? err.message : 'Failed to create playlist.');
    } finally {
      setPlaylistSubmitting(false);
    }
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setProfileSaving(true);
    setProfileMsg('');
    try {
      let avatarUrl: string | undefined;
      let coverUrl: string | undefined;
      if (avatarFile) {
        const res = await uploadDeviceFile(avatarFile);
        avatarUrl = res.url;
      }
      if (coverProfileFile) {
        const res = await uploadDeviceFile(coverProfileFile);
        coverUrl = res.url;
      }
      const computedLocation = location.trim() || [city.trim(), country.trim()].filter(Boolean).join(', ');
      await updateMyProfile({
        displayName: displayName.trim() || currentProfile.displayName,
        username: username.trim().replace(/^@/, ''),
        bio: bio.trim(),
        country: country.trim(),
        city: city.trim(),
        location: computedLocation,
        genre: genre.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        socialLinks: {
          website: website.trim(),
          instagram: instagram.trim(),
          tiktok: tiktok.trim(),
          facebook: facebook.trim(),
        },
        avatarUrl,
        coverUrl,
      });
      setAvatarFile(null);
      setCoverProfileFile(null);
      setShowProfilePreview(false);
      setProfileMsg('Profile saved and published.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSecureEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAuthEmail.trim()) return;
    setEmailSaving(true);
    setEmailMsg('');
    try {
      const msg = await changeUserEmailSecurely(newAuthEmail.trim(), currentPassword || undefined);
      setEmailMsg(msg);
      setNewAuthEmail('');
      setCurrentPassword('');
    } catch (err) {
      setEmailMsg(err instanceof Error ? err.message : 'Could not send email verification.');
    } finally {
      setEmailSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!firebaseUser.email) return;
    setResetMsg('');
    try {
      await sendPasswordReset(firebaseUser.email);
      setResetMsg(`Password reset email sent to ${firebaseUser.email}.`);
    } catch (err) {
      setResetMsg(err instanceof Error ? err.message : 'Could not send password reset email.');
    }
  };

  const renderWorkflowStepper = (
    stepLabel1: string,
    hasVerifiedPayment: boolean,
    isProcessing: boolean,
    isPublished: boolean,
    feeZmw: number
  ) => {
    const activeStep = isPublished ? 4 : isProcessing ? 4 : hasVerifiedPayment ? 3 : 1;
    const isFree = isAdmin || feeZmw <= 0;
    const steps = isFree
      ? [
          { n: 1, label: stepLabel1 },
          { n: 2, label: isAdmin ? 'Admin Free Pass' : 'Free Upload Active' },
          { n: 3, label: 'No Fee Required' },
          { n: 4, label: 'Complete Upload' },
        ]
      : [
          { n: 1, label: stepLabel1 },
          { n: 2, label: `Payment Checkout (K${feeZmw})` },
          { n: 3, label: 'Payment Verification' },
          { n: 4, label: 'Complete Upload' },
        ];
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
        {steps.map((s) => {
          const done = activeStep > s.n || (s.n === 3 && hasVerifiedPayment);
          const current = activeStep === s.n;
          return (
            <div
              key={s.n}
              className={`rounded-xl px-3 py-2 border text-[11px] font-bold flex items-center gap-1.5 ${
                done
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                  : current
                    ? 'bg-[#C8F900]/15 border-[#C8F900]/40 text-[#C8F900]'
                    : 'bg-[#151520] border-white/10 text-zinc-400'
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-[#0B0B12] border border-current flex items-center justify-center text-[10px] shrink-0">
                {done ? '✓' : s.n}
              </span>
              <span className="truncate">{s.label}</span>
            </div>
          );
        })}
      </div>
    );
  };

  const handlePublishStudioPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postCaption.trim() && !postMediaFile && !postTrackId) return;
    setPostSubmitting(true);
    setPostMsg('');
    setPostUploadPct(postMediaFile ? 10 : 50);
    try {
      let mediaUrl: string | undefined;
      let mediaType: 'none' | 'image' | 'video' | 'track' = 'none';
      if (postMediaFile) {
        const up = await uploadDeviceFile(postMediaFile, setPostUploadPct);
        mediaUrl = up.url;
        mediaType = postMediaFile.type.startsWith('video/') ? 'video' : 'image';
      } else if (postTrackId) {
        mediaType = 'track';
      }
      await createFeedPost({
        content: postCaption.trim() || 'New update on Zedvevo',
        mediaUrl,
        mediaType,
        trackId: postTrackId || undefined,
      });
      setPostCaption('');
      setPostTrackId('');
      setPostMediaFile(null);
      if (postMediaPreview) URL.revokeObjectURL(postMediaPreview);
      setPostMediaPreview('');
      setPostMsg('Published to Zedvevo Community Feed!');
    } catch (err) {
      setPostMsg(err instanceof Error ? err.message : 'Failed to publish post.');
    } finally {
      setPostSubmitting(false);
      setPostUploadPct(0);
    }
  };

  const tabItems: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: TrendingUp },
    { id: 'upload_music', label: 'Upload Music', icon: Upload },
    { id: 'upload_video', label: 'Upload Video', icon: Video },
    { id: 'creator_posts', label: 'Photos & Posts', icon: ImageIcon },
    ...(currentProfile.role === 'label'
      ? [{ id: 'label_roster' as StudioTab, label: 'Label Roster', icon: Building2 }]
      : []),
    { id: 'my_music', label: 'My Music', icon: Music },
    { id: 'albums', label: 'Albums & EPs', icon: Disc3 },
    { id: 'my_videos', label: 'My Videos', icon: Disc },
    { id: 'followers', label: 'Followers', icon: Users },
    { id: 'settings', label: 'Profile Settings', icon: Settings },
    { id: 'upload_history', label: 'Upload History', icon: History },
    { id: 'payment_history', label: 'Payment History', icon: Receipt },
    { id: 'monetization', label: 'Monetization – Coming Soon', icon: Sparkles },
  ];

  const myUploadPayments = uploadPayments.filter((p) => p.userId === firebaseUser.uid);
  const myUploadRecords = uploadRecords.filter((r) => r.userId === firebaseUser.uid);
  const myProcessingJobs = uploadProcessingJobs.filter((j) => j.userId === firebaseUser.uid);

  const managedIds = currentProfile.managedArtistIds || [];
  const managedArtists = profiles.filter((p) => managedIds.includes(p.uid));
  const candidateArtists = profiles.filter(
    (p) =>
      p.uid !== currentProfile.uid &&
      !managedIds.includes(p.uid) &&
      (p.role === 'artist' || p.role === 'creator') &&
      (!rosterSearch.trim() ||
        p.displayName.toLowerCase().includes(rosterSearch.toLowerCase()) ||
        (p.genre || '').toLowerCase().includes(rosterSearch.toLowerCase()))
  );

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      {/* Obsidian Studio Banner */}
      <div className="zed-discover-gradient border border-white/15 rounded-3xl p-6 md:p-8 text-white flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-2xl relative overflow-hidden">
        <div className="flex items-center gap-4">
          {currentProfile.avatarUrl ? (
            <SmartImage
              src={currentProfile.avatarUrl}
              alt={currentProfile.displayName}
              priority
              fallbackType="avatar"
              fallbackLabel={currentProfile.displayName}
              className="w-16 h-16 md:w-20 md:h-20 rounded-2xl object-cover ring-2 ring-[#C8F900]"
            />
          ) : (
            <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-[#C8F900] text-[#05050A] font-extrabold text-2xl flex items-center justify-center">
              {currentProfile.displayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <span className="text-[11px] font-bold text-[#C8F900]">
              {currentProfile.role === 'label'
                ? 'Zedvevo Record Label Workspace'
                : currentProfile.role === 'influencer'
                  ? 'Zedvevo Influencer Studio'
                  : isCreatorMode
                    ? 'Zedvevo Creator Workspace'
                    : 'Zedvevo Artist Studio'}
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <h2 className="font-display text-xl md:text-2xl font-extrabold text-white">{currentProfile.displayName}</h2>
              {currentProfile.verified && <MetaVerifiedBadge className="w-5 h-5 shrink-0 inline-block" />}
            </div>
            <p className="text-xs text-white/80 mt-0.5 capitalize">
              Role: {currentProfile.role} ·{' '}
              {currentProfile.location ||
                [currentProfile.city, currentProfile.country].filter(Boolean).join(', ') ||
                'Location not set'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              {(
                [
                  { id: 'listener', label: 'Listener' },
                  { id: 'artist', label: 'Artist' },
                  { id: 'creator', label: 'Creator' },
                  { id: 'label', label: 'Record Label' },
                  { id: 'influencer', label: 'Influencer' },
                ] as Array<{ id: AccountRole; label: string }>
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void updateMyAccountRole(r.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                    currentProfile.role === r.id
                      ? 'bg-[#C8F900] text-[#05050A] font-extrabold shadow-sm'
                      : 'bg-[#05050A]/40 text-zinc-200 border border-white/15 hover:bg-white/15'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStudioTab('upload_music')}
            className="zed-btn-gold font-extrabold px-4 py-2.5 rounded-full text-xs shadow-md transition-colors"
          >
            {isAdmin ? 'Upload Song · Free (Admin)' : songFeeZmw <= 0 ? 'Upload Song · Free' : `Upload Song · K${songFeeZmw}`}
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('upload_video')}
            className="zed-btn-icon-surface font-bold px-4 py-2.5 rounded-full text-xs transition-colors"
          >
            {isAdmin ? 'Upload Video · Free (Admin)' : videoFeeZmw <= 0 ? 'Upload Video · Free' : `Upload Video · K${videoFeeZmw}`}
          </button>
          {navigateAppTab && (
            <button
              type="button"
              onClick={() => navigateAppTab('routenote')}
              className="bg-[#05050A]/55 hover:bg-[#05050A]/75 border border-[#A855F7]/50 text-white font-bold px-4 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5 shadow-md transition-colors"
            >
              <Disc3 className="w-3.5 h-3.5 text-[#FACC15]" /> Music Distribution
            </button>
          )}
        </div>
      </div>

      {/* Dashboard Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {tabItems.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStudioTab(tab.id)}
              className={`px-4 py-2.5 rounded-full text-xs font-bold whitespace-nowrap flex items-center gap-2 transition-colors ${
                studioTab === tab.id
                  ? 'zed-btn-icon'
                  : 'bg-[#151520] text-zinc-300 border border-white/10 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {studioTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Songs</span>
              <h3 className="text-2xl font-extrabold text-white mt-1 tabular-nums">{myTracks.length}</h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Jingle Branded</span>
              <h3 className="text-2xl font-extrabold text-[#C8F900] mt-1 tabular-nums">{brandedCount}</h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Videos</span>
              <h3 className="text-2xl font-extrabold text-white mt-1 tabular-nums">{myVideos.length}</h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Plays &amp; Views</span>
              <h3 className="text-2xl font-extrabold text-white mt-1 tabular-nums">
                {formatViewsMetric(totalPlays + totalVideoViews)}
              </h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">MP3 Downloads</span>
              <h3 className="text-2xl font-extrabold text-[#F0ABFC] mt-1 tabular-nums">
                {formatCompactMetric(totalDownloads)}
              </h3>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-zinc-400 font-semibold">Followers · Likes</span>
              <h3 className="text-2xl font-extrabold text-[#C8F900] mt-1 tabular-nums">
                {formatCompactMetric(
                  Array.isArray(currentProfile.followerIds) ? followersList.length : currentProfile.followersCount || followersList.length
                )}{' '}
                · {formatCompactMetric(totalLikes)}
              </h3>
            </div>
          </div>

          <div className="ios-card p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0 flex-1">
              <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#C8F900]" />
                {formatFollowersMetric(
                  Array.isArray(currentProfile.followerIds) ? followersList.length : currentProfile.followersCount || followersList.length
                )}
              </p>
              {followersList.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {followersList.slice(0, 8).map((fl) => (
                    <span
                      key={fl.uid}
                      className="px-2.5 py-1 rounded-full bg-[#151520] border border-white/10 text-zinc-200 text-[11px] font-bold"
                    >
                      {fl.displayName}
                    </span>
                  ))}
                  {followersList.length > 8 && (
                    <button
                      type="button"
                      onClick={() => setStudioTab('followers')}
                      className="text-[11px] font-bold text-[#C8F900] hover:underline"
                    >
                      +{followersList.length - 8} more
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-zinc-400">
                  {loadingFollowers ? 'Loading follower names...' : 'No followers yet.'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setStudioTab('followers')}
              className="px-4 py-2 rounded-full zed-btn-icon text-xs font-extrabold shrink-0 transition-colors"
            >
              View All Followers
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-3">
              <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#C8F900]" /> Track Performance Breakdown
              </h3>
              {myTracks.length === 0 ? (
                <p className="text-xs text-zinc-400">Upload a song to view streaming and download analytics.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {myTracks.map((t) => (
                    <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{t.title}</p>
                        <p className="text-zinc-400">
                          {t.genre} · {t.jingleApplied ? 'Jingle Branded' : 'Pending Jingle'}
                        </p>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <p className="font-bold text-white">{formatViewsMetric(t.plays)}</p>
                        <p className="text-zinc-400">
                          {formatCompactMetric(t.downloads)} dl · {formatLikesMetric(t.likes)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ios-card p-6 space-y-3">
              <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#C8F900]" /> Recent Upload &amp; Mastering Activity
              </h3>
              {audioProcessingJobs.length === 0 && myProcessingJobs.length === 0 ? (
                <p className="text-xs text-zinc-400">No audio or upload processing jobs recorded yet.</p>
              ) : (
                <div className="divide-y divide-white/10 max-h-64 overflow-y-auto">
                  {myProcessingJobs.slice(0, 6).map((job) => (
                    <div key={job.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          {job.title || job.uploadId} ({job.uploadType})
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">{job.message}</p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full font-bold text-[11px] shrink-0 ${
                          job.status === 'completed'
                            ? 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                            : job.status === 'failed'
                              ? 'bg-rose-500/15 border border-rose-400/35 text-rose-200'
                              : 'bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC]'
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>
                  ))}
                  {audioProcessingJobs.slice(0, 6).map((job) => (
                    <div key={job.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{job.trackTitle}</p>
                        <p className="text-[11px] text-zinc-400 truncate">{job.message}</p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full font-bold text-[11px] shrink-0 ${
                          job.status === 'completed'
                            ? 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                            : 'bg-amber-500/15 border border-amber-400/35 text-amber-200'
                        }`}
                      >
                        {job.status === 'completed' ? 'Branded' : 'Pending'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* UPLOAD MUSIC (DYNAMIC FEE WORKFLOW) */}
      {studioTab === 'upload_music' && (
        <div className="ios-card p-6 md:p-8 max-w-2xl mx-auto space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-xl font-extrabold text-white">Upload Music From Device</h3>
              <p className="text-xs text-zinc-400 mt-1">
                {isAdmin || songFeeZmw <= 0
                  ? 'Upload and publish songs free with automatic Zedvevo MP3 jingle mastering.'
                  : `Song upload only charge: K${songFeeZmw} ZMW via Mobile Money per song release. Includes automatic Zedvevo MP3 jingle mastering.`}
              </p>
            </div>
            <span className="bg-[#C8F900]/15 border border-[#C8F900]/35 text-[#C8F900] font-extrabold text-xs px-3.5 py-1.5 rounded-full tabular-nums">
              {isAdmin || songFeeZmw <= 0 ? 'Free Upload' : `Song Fee: K${songFeeZmw} ZMW`}
            </span>
          </div>

          {renderWorkflowStepper(
            'Song Details',
            Boolean(verifiedSongProof),
            musicSubmitting,
            musicStatusMsg?.type === 'success',
            songFeeZmw
          )}

          {verifiedSongProof && (
            <div className="rounded-2xl p-4 bg-emerald-500/15 border border-emerald-400/35 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-200">
              <div>
                <p className="font-extrabold">Payment Verified ({verifiedSongProof.paymentReference})</p>
                <p className="text-[11px] mt-0.5 text-emerald-200/80">
                  Your payment proof is locked to this upload session — click below to complete processing without paying again.
                </p>
              </div>
              <button
                type="button"
                disabled={musicSubmitting}
                onClick={() => void executeSongProcessingAndPublish(verifiedSongProof)}
                className="zed-btn-gold font-extrabold px-4 py-2 rounded-full text-xs"
              >
                {musicSubmitting ? 'Processing...' : 'Resume Upload (Already Paid)'}
              </button>
            </div>
          )}

          {!verifiedSongProof &&
            serverMyPayments
              .filter(
                (t) =>
                  t.uploadType === 'song' &&
                  t.status === 'paid' &&
                  t.uploadAuthToken &&
                  (!t.consumedByMedia || t.mediaProcessingFailed || !t.contentId) &&
                  (t.workflowStatus !== 'UPLOAD_COMPLETED' || !t.contentId)
              )
              .slice(0, 1)
              .map((pendingPaid) => (
                <div
                  key={pendingPaid.paymentReference}
                  className="rounded-2xl p-4 bg-emerald-500/15 border border-emerald-400/35 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-200"
                >
                  <div>
                    <p className="font-extrabold">
                      Saved Paid Song Upload Ready to Resume ({pendingPaid.paymentReference})
                    </p>
                    <p className="text-[11px] mt-0.5 text-emerald-200/80">
                      {pendingPaid.title ? `"${pendingPaid.title}" — ` : ''}
                      Your upload payment is already verified in the database. Re-select your audio &amp; cover artwork if cleared by refresh, then tap Resume to publish without paying again.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const restored: VerifiedUploadPaymentProof = {
                        uploadAuthToken: pendingPaid.uploadAuthToken!,
                        paymentReference: pendingPaid.paymentReference,
                        providerTransactionId: pendingPaid.providerTransactionId || pendingPaid.paymentReference,
                        uploadId: pendingPaid.uploadId,
                        network: pendingPaid.paymentMethod,
                        phoneNumber: pendingPaid.phoneNumber,
                        amount: Number(pendingPaid.amount ?? songFeeZmw),
                      };
                      setSongUploadId(pendingPaid.uploadId);
                      if (pendingPaid.title && !songTitle) setSongTitle(pendingPaid.title);
                      setVerifiedSongProof(restored);
                      verifiedSongProofRef.current = restored;
                      if (songDraftRef.current.audioFile && songDraftRef.current.coverFile) {
                        void executeSongProcessingAndPublish(restored);
                      }
                    }}
                    className="bg-emerald-500 hover:bg-emerald-400 text-[#05050A] font-extrabold px-4 py-2 rounded-full text-xs"
                  >
                    Attach Paid Receipt (No Extra Charge)
                  </button>
                </div>
              ))}

          {!verifiedSongProof &&
            serverMyPayments
              .filter(
                (t) =>
                  t.uploadType === 'song' &&
                  t.uploadId === songUploadId &&
                  ['insufficient_funds', 'failed', 'declined', 'cancelled', 'timeout'].includes(t.status)
              )
              .slice(0, 1)
              .map((failedTx) => (
                <div
                  key={failedTx.paymentReference}
                  className="rounded-2xl p-4 bg-rose-500/15 border border-rose-400/35 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200"
                >
                  <div>
                    <p className="font-extrabold">
                      Upload Rejected — Lipila Payment Failed ({failedTx.paymentReference})
                    </p>
                    <p className="text-[11px] mt-0.5 text-rose-200/80">
                      {failedTx.failureReason || failedTx.statusMessage || `Status: ${failedTx.status}. Your song was not published.`}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-rose-500/25 border border-rose-400/40 text-rose-100 text-[10px] font-extrabold uppercase">
                    {failedTx.status.replace('_', ' ')}
                  </span>
                </div>
              ))}

          {songPipelineItems.length > 0 && (
            <div className="rounded-2xl p-4 bg-[#151520] border border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#C8F900]" />
                  <h4 className="text-xs font-extrabold text-white tracking-wide">
                    Song Payment &amp; Auto-Publish Queue
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshSongPipeline()}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-300 hover:text-white"
                >
                  <RefreshCw className="w-3 h-3" /> Refresh
                </button>
              </div>
              <div className="space-y-2">
                {songPipelineItems.slice(0, 6).map((item) => {
                  const isPaid = item.paymentStatus === 'SUCCESSFUL';
                  const isFailedPayment = item.paymentStatus === 'FAILED';
                  const jobStatus = item.uploadStatus || (isPaid ? 'QUEUED' : isFailedPayment ? 'FAILED' : 'PENDING');
                  const canRetryPaid = isPaid && (jobStatus === 'QUEUED' || jobStatus === 'FAILED');
                  return (
                    <div
                      key={item.paymentId}
                      className={`rounded-xl p-3 border text-xs flex flex-wrap items-center justify-between gap-2.5 ${
                        isFailedPayment
                          ? 'bg-rose-500/10 border-rose-400/30 text-rose-100'
                          : jobStatus === 'PUBLISHED'
                            ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
                            : isPaid
                              ? 'bg-amber-500/10 border-amber-400/30 text-amber-100'
                              : 'bg-[#0B0B12] border-white/10 text-zinc-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-white truncate max-w-[200px]">
                            {item.title || 'Song Upload'}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-400">
                            {item.paymentReference}
                          </span>
                          <span className="text-[10px] font-bold text-zinc-300 tabular-nums">
                            · K{item.amount} {item.currency}
                          </span>
                        </div>
                        <p className="text-[11px] opacity-85">
                          {isFailedPayment
                            ? `Payment failed — not uploaded.${item.failureReason ? ` ${item.failureReason}` : ''}`
                            : jobStatus === 'PUBLISHED'
                              ? 'Payment verified & song automatically published.'
                              : jobStatus === 'UPLOADING' || item.queueStatus === 'PROCESSING'
                                ? 'Payment verified — uploading & publishing automatically...'
                                : jobStatus === 'FAILED'
                                  ? `Payment verified, upload interrupted${item.errorMessage ? `: ${item.errorMessage}` : '.'} Retry without paying again.`
                                  : isPaid
                                    ? 'Payment verified — queued for automatic publishing.'
                                    : 'Waiting for payment confirmation before uploading.'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                            isFailedPayment
                              ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                              : jobStatus === 'PUBLISHED'
                                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                                : isPaid
                                  ? 'bg-[#D946EF]/20 border-[#D946EF]/40 text-[#C8F900]'
                                  : 'bg-white/5 border-white/15 text-zinc-300'
                          }`}
                        >
                          {isFailedPayment ? 'NOT UPLOADED' : jobStatus}
                        </span>
                        {canRetryPaid && (
                          <button
                            type="button"
                            disabled={retryingPipelineRef === item.paymentReference || musicSubmitting}
                            onClick={() => void handleRetrySongPipelineItem(item)}
                            className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-[#05050A] font-extrabold px-3 py-1 rounded-full text-[10px]"
                          >
                            {retryingPipelineRef === item.paymentReference
                              ? 'Queuing...'
                              : 'Retry Publish (Free)'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-2xl p-4 bg-[#151520] border border-[#D946EF]/30 flex items-start gap-3">
            {jingleSettings.enabled && jingleSettings.jingleUrl ? (
              <ShieldCheck className="w-5 h-5 text-[#C8F900] shrink-0 mt-0.5" />
            ) : (
              <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="text-xs text-zinc-300">
              <p className="font-bold text-white">
                {jingleSettings.enabled && jingleSettings.jingleUrl
                  ? `Automatic Zedvevo Jingle Active (${jingleSettings.position === 'beginning' ? 'Intro' : 'Outro'})`
                  : 'Official Jingle Pending Admin Setup'}
              </p>
              <p className="text-zinc-400 mt-0.5">
                {jingleSettings.enabled && jingleSettings.jingleUrl
                  ? `Zedvevo will mix "${jingleSettings.jingleName || 'Official Jingle'}" into your track before publishing.`
                  : 'Your song will stream immediately and wait for admin jingle branding before MP3 downloads unlock.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleMusicUploadSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block bg-[#151520] border-2 border-dashed border-white/15 hover:border-[#C8F900] rounded-2xl p-4 cursor-pointer text-center transition-colors">
                <Music className="w-6 h-6 text-[#C8F900] mx-auto mb-1.5" />
                <span className="text-xs font-bold text-white block truncate">
                  {audioFile ? audioFile.name : 'Select Audio File (MP3/WAV/FLAC)'}
                </span>
                <span className="text-[11px] text-zinc-400">
                  {audioFile ? `${(audioFile.size / (1024 * 1024)).toFixed(2)} MB` : 'Max 200 MB · MP3/WAV/FLAC'}
                </span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.mpga,.mp2,.wav,.wave,.bwf,.flac,.m4a,.aac,.ogg,.opus,.amr"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setAudioFile(f);
                    if (f) {
                      void materializePickedFile(f).then((buffered) => {
                        if (buffered !== f) {
                          setAudioFile((curr) => (curr === f ? buffered : curr));
                        }
                      });
                    }
                  }}
                  className="hidden"
                />
              </label>

              <label
                className={`block bg-[#151520] border-2 border-dashed rounded-2xl p-4 cursor-pointer text-center transition-colors ${
                  coverFile ? 'border-emerald-400/60 bg-emerald-500/10' : 'border-white/15 hover:border-[#C8F900]'
                }`}
              >
                {coverPreview ? (
                  <img src={coverPreview} alt="Song cover artwork preview" className="w-12 h-12 rounded-xl object-cover mx-auto mb-1.5 ring-2 ring-emerald-400/60" />
                ) : (
                  <Upload className="w-6 h-6 text-[#F0ABFC] mx-auto mb-1.5" />
                )}
                <span className="text-xs font-bold text-white block truncate">
                  {coverFile ? coverFile.name : 'Cover Artwork (Required)'}
                </span>
                <span className="text-[11px] text-zinc-400">
                  {coverFile
                    ? `${(coverFile.size / (1024 * 1024)).toFixed(2)} MB · Original image preserved`
                    : 'JPG, PNG, or WebP (max 15 MB) · Required to publish'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    const isLikelyImage =
                      f &&
                      (f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|svg|ico)$/i.test(f.name || ''));
                    if (f && !isLikelyImage) {
                      setMusicStatusMsg({ type: 'warning', text: 'Please select a valid image file (JPG, PNG, or WebP).' });
                      return;
                    }
                    if (f && f.size > 15 * 1024 * 1024) {
                      setMusicStatusMsg({ type: 'warning', text: 'Cover artwork must be 15 MB or smaller.' });
                      return;
                    }
                    setCoverFile(f);
                    if (coverPreview) URL.revokeObjectURL(coverPreview);
                    setCoverPreview(f ? URL.createObjectURL(f) : '');
                    if (f) {
                      void materializePickedFile(f).then((buffered) => {
                        if (buffered !== f) {
                          setCoverFile((curr) => (curr === f ? buffered : curr));
                        }
                      });
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Song Title</label>
                <input
                  type="text"
                  value={songTitle}
                  onChange={(e) => setSongTitle(e.target.value)}
                  placeholder="Enter song title"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Artist Name (Custom / Optional)</label>
                <input
                  type="text"
                  maxLength={120}
                  value={songArtistName}
                  onChange={(e) => setSongArtistName(e.target.value)}
                  placeholder={currentProfile.displayName || 'Enter artist name'}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Genre</label>
                <select
                  value={songGenre}
                  onChange={(e) => setSongGenre(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                >
                  <option value="Afro-Pop" className="bg-[#151520] text-white">Afro-Pop</option>
                  <option value="Hip Hop" className="bg-[#151520] text-white">Hip Hop</option>
                  <option value="Zed Beats" className="bg-[#151520] text-white">Zed Beats</option>
                  <option value="Afro-Soul" className="bg-[#151520] text-white">Afro-Soul</option>
                  <option value="Gospel" className="bg-[#151520] text-white">Gospel</option>
                  <option value="Amapiano" className="bg-[#151520] text-white">Amapiano</option>
                  <option value="R&B" className="bg-[#151520] text-white">R&amp;B</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Featuring Artist (Optional)</label>
                <input
                  type="text"
                  value={songFeaturing}
                  onChange={(e) => setSongFeaturing(e.target.value)}
                  placeholder="Optional featuring artist"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Producer (Optional)</label>
                <input
                  type="text"
                  value={songProducer}
                  onChange={(e) => setSongProducer(e.target.value)}
                  placeholder="Producer name"
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Attach to Album (Optional)</label>
                {myAlbums.length > 0 ? (
                  <select
                    value={songAlbumId}
                    onChange={(e) => setSongAlbumId(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="" className="bg-[#151520] text-white">Single Release (No Album)</option>
                    {myAlbums.map((alb) => (
                      <option key={alb.id} value={alb.id} className="bg-[#151520] text-white">
                        {alb.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={songAlbumName}
                    onChange={(e) => setSongAlbumName(e.target.value)}
                    placeholder="Single or EP title"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Lyrics (Optional)</label>
              <textarea
                value={songLyrics}
                onChange={(e) => setSongLyrics(e.target.value)}
                placeholder="Paste lyrics..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm h-24 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishNow}
                  onChange={(e) => setPublishNow(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Publish immediately to Music catalog (uncheck to save as Draft)
              </label>

              <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadPermitted}
                  onChange={(e) => setDownloadPermitted(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Permit fans to download official Zedvevo branded MP3
              </label>

              <label className="flex items-start gap-2 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={copyrightOk}
                  onChange={(e) => setCopyrightOk(e.target.checked)}
                  className="accent-[#C8F900] mt-0.5"
                  required
                />
                <span>
                  I confirm I hold the necessary rights and copyright permissions to distribute this audio and artwork on Zedvevo.
                </span>
              </label>
            </div>

            {musicSubmitting && (
              <div className="space-y-1.5">
                <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                  <div className="bg-gradient-to-r from-[#C8F900] to-[#D946EF] h-full transition-all" style={{ width: `${musicProgress}%` }} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-zinc-400 tabular-nums flex-1 min-w-0 truncate">
                    {musicStepLabel || 'Processing...'} ({musicProgress}%)
                  </p>
                  <button
                    type="button"
                    onClick={() => musicUploadAbortRef.current?.abort()}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-300 hover:text-rose-300 px-2.5 py-0.5 rounded-full border border-white/15 hover:border-rose-400/40 bg-[#151520] shrink-0 transition-colors"
                  >
                    <X className="w-3 h-3" /> Cancel
                  </button>
                </div>
              </div>
            )}

            {musicStatusMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
                  musicStatusMsg.type === 'warning'
                    ? 'bg-amber-500/15 border border-amber-400/35 text-amber-200'
                    : 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                }`}
              >
                <span className="flex-1 min-w-0">{musicStatusMsg.text}</span>
                {musicStatusMsg.type === 'warning' && musicStatusMsg.canRetry && (
                  <button
                    type="button"
                    disabled={musicSubmitting}
                    onClick={() =>
                      void executeSongProcessingAndPublish(
                        isAdmin ? null : verifiedSongProof,
                        { adminDirect: isAdmin }
                      )
                    }
                    className="inline-flex items-center gap-1.5 zed-btn-gold disabled:opacity-60 font-extrabold px-3.5 py-2 rounded-full text-xs shrink-0 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Retry Upload
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={musicSubmitting}
              className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3.5 rounded-full text-sm transition-colors flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" />
              {musicSubmitting
                ? 'Processing & Branding Track...'
                : isAdmin
                  ? 'Upload & Publish Song Free (Admin)'
                  : verifiedSongProof
                    ? 'Retry Upload (Already Paid)'
                    : membershipActive
                      ? 'Upload & Publish Song Free (1-Year Member)'
                      : songFeeZmw <= 0
                        ? 'Continue Free & Upload Song'
                        : `Continue to K${songFeeZmw} Mobile Money Payment`}
            </button>

            {!isAdmin && (
              <ArtistMembershipBanner
                feeZmw={annualMembershipFeeZmw}
                membership={myMembership}
                membershipActive={membershipActive}
                freeArtworksRemaining={freeArtworksRemaining}
                onOpenCheckout={() => setShowMembershipModal(true)}
                onMembershipUpdated={(updated) => {
                  setMyMembership(updated);
                  setMembershipActive(updated.status === 'active');
                  setFreeArtworksRemaining(Math.max(0, updated.freeArtworksTotal - updated.freeArtworksUsed));
                }}
              />
            )}
          </form>
        </div>
      )}

      {/* UPLOAD VIDEO (DYNAMIC FEE / ADMIN FREE WORKFLOW) */}
      {studioTab === 'upload_video' && (
        <div className="space-y-6 max-w-3xl mx-auto">
          <div className="ios-card p-6 md:p-8 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-xl font-extrabold text-white">
                  {isCreatorMode ? 'Creator Video Publishing Studio' : 'Upload & Publish Video'}
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  {isAdmin || videoFeeZmw <= 0
                    ? 'Publish videos free directly to Official Zedvevo Videos.'
                    : `Video upload only charge: K${videoFeeZmw} ZMW via Mobile Money per video upload. Videos publish centrally to Official Zedvevo Videos.`}
                </p>
              </div>
              <span className="bg-[#C8F900]/15 border border-[#C8F900]/35 text-[#C8F900] font-extrabold text-xs px-3.5 py-1.5 rounded-full tabular-nums">
                {isAdmin || videoFeeZmw <= 0 ? 'Free Upload' : `Video Fee: K${videoFeeZmw} ZMW`}
              </span>
            </div>

            {renderWorkflowStepper(
              'Video Details',
              Boolean(verifiedVideoProof),
              videoSubmitting,
              videoStatusMsg?.type === 'success',
              videoFeeZmw
            )}

            {verifiedVideoProof && (
              <div className="rounded-2xl p-4 bg-emerald-500/15 border border-emerald-400/35 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-200">
                <div>
                  <p className="font-extrabold">Payment Verified ({verifiedVideoProof.paymentReference})</p>
                  <p className="text-[11px] mt-0.5 text-emerald-200/80">
                    Your payment receipt is saved for this session — retry uploading without paying again.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={videoSubmitting}
                  onClick={() => void executeVideoUploadAndPublish(verifiedVideoProof)}
                  className="zed-btn-gold font-extrabold px-4 py-2 rounded-full text-xs"
                >
                  {videoSubmitting ? 'Publishing...' : 'Resume Upload (Already Paid)'}
                </button>
              </div>
            )}

            {!verifiedVideoProof &&
              serverMyPayments
                .filter(
                  (t) =>
                    t.uploadType === 'video' &&
                    t.status === 'paid' &&
                    t.uploadAuthToken &&
                    (!t.consumedByMedia || t.mediaProcessingFailed) &&
                    t.workflowStatus !== 'UPLOAD_COMPLETED'
                )
                .slice(0, 1)
                .map((pendingPaid) => (
                  <div
                    key={pendingPaid.paymentReference}
                    className="rounded-2xl p-4 bg-emerald-500/15 border border-emerald-400/35 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-200"
                  >
                    <div>
                      <p className="font-extrabold">
                        Saved Paid Video Upload Ready to Resume ({pendingPaid.paymentReference})
                      </p>
                      <p className="text-[11px] mt-0.5 text-emerald-200/80">
                        {pendingPaid.title ? `"${pendingPaid.title}" — ` : ''}
                        Your upload payment is already verified in the database. Re-select your video if cleared by refresh, then resume without paying again.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const restored: VerifiedUploadPaymentProof = {
                          uploadAuthToken: pendingPaid.uploadAuthToken!,
                          paymentReference: pendingPaid.paymentReference,
                          providerTransactionId: pendingPaid.providerTransactionId || pendingPaid.paymentReference,
                          uploadId: pendingPaid.uploadId,
                          network: pendingPaid.paymentMethod,
                          phoneNumber: pendingPaid.phoneNumber,
                          amount: Number(pendingPaid.amount ?? videoFeeZmw),
                        };
                        setVideoUploadId(pendingPaid.uploadId);
                        if (pendingPaid.title && !videoTitle) setVideoTitle(pendingPaid.title);
                        setVerifiedVideoProof(restored);
                      }}
                      className="bg-emerald-500 hover:bg-emerald-400 text-[#05050A] font-extrabold px-4 py-2 rounded-full text-xs"
                    >
                      Attach Paid Receipt (No Extra Charge)
                    </button>
                  </div>
                ))}

            {!verifiedVideoProof &&
              serverMyPayments
                .filter(
                  (t) =>
                    t.uploadType === 'video' &&
                    t.uploadId === videoUploadId &&
                    ['insufficient_funds', 'failed', 'declined', 'cancelled', 'timeout'].includes(t.status)
                )
                .slice(0, 1)
                .map((failedTx) => (
                  <div
                    key={failedTx.paymentReference}
                    className="rounded-2xl p-4 bg-rose-500/15 border border-rose-400/35 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200"
                  >
                    <div>
                      <p className="font-extrabold">
                        Upload Rejected — Lipila Payment Failed ({failedTx.paymentReference})
                      </p>
                      <p className="text-[11px] mt-0.5 text-rose-200/80">
                        {failedTx.failureReason || failedTx.statusMessage || `Status: ${failedTx.status}. Your video was not published.`}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-rose-500/25 border border-rose-400/40 text-rose-100 text-[10px] font-extrabold uppercase">
                      {failedTx.status.replace('_', ' ')}
                    </span>
                  </div>
                ))}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setVideoSource('central_publish')}
                className={`px-4 py-2.5 rounded-full text-xs font-bold transition-colors ${
                  videoSource === 'central_publish'
                    ? 'zed-btn-icon'
                    : 'bg-[#151520] text-zinc-400 border border-white/10 hover:text-white'
                }`}
              >
                Publish to Official Zedvevo Videos
              </button>
              <button
                type="button"
                onClick={() => setVideoSource('device')}
                className={`px-4 py-2.5 rounded-full text-xs font-bold transition-colors ${
                  videoSource === 'device'
                    ? 'zed-btn-icon'
                    : 'bg-[#151520] text-zinc-400 border border-white/10 hover:text-white'
                }`}
              >
                Upload Direct Device Stream
              </button>
            </div>

            <form onSubmit={handleVideoUploadSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block bg-[#151520] border-2 border-dashed border-white/15 hover:border-[#C8F900] rounded-2xl p-4 cursor-pointer text-center transition-colors">
                  <Video className="w-6 h-6 text-[#C8F900] mx-auto mb-1.5" />
                  <span className="text-xs font-bold text-white block truncate">
                    {videoFile ? videoFile.name : 'Select Video File (MP4 / MOV / WEBM)'}
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {videoFile ? `${(videoFile.size / (1024 * 1024)).toFixed(2)} MB` : 'Max 200 MB from device'}
                  </span>
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setVideoFile(f);
                      if (f) {
                        void materializePickedFile(f).then((buffered) => {
                          if (buffered !== f) {
                            setVideoFile((curr) => (curr === f ? buffered : curr));
                          }
                        });
                        if (!thumbFile) {
                          void extractVideoThumbnailFile(f, videoTitle).then((extracted) => {
                            if (extracted && !videoDraftRef.current.thumbFile) {
                              setThumbFile(extracted);
                              setThumbPreview((prev) => {
                                if (prev) URL.revokeObjectURL(prev);
                                return URL.createObjectURL(extracted);
                              });
                            }
                          });
                        }
                      }
                    }}
                    className="hidden"
                  />
                </label>

                <label className="block bg-[#151520] border-2 border-dashed border-white/15 hover:border-[#C8F900] rounded-2xl p-4 cursor-pointer text-center transition-colors">
                  {thumbPreview ? (
                    <img
                      src={thumbPreview}
                      alt="Thumbnail preview"
                      className="w-16 h-10 rounded-lg object-cover mx-auto mb-1.5"
                    />
                  ) : (
                    <Upload className="w-6 h-6 text-[#F0ABFC] mx-auto mb-1.5" />
                  )}
                  <span className="text-xs font-bold text-white block truncate">
                    {thumbFile
                      ? thumbFile.name
                      : 'Custom Thumbnail (Optional · Auto-Captured)'}
                  </span>
                  <span className="text-[11px] text-zinc-400">1280×720 16:9 JPG/PNG/WEBP</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setThumbFile(f);
                      if (thumbPreview) URL.revokeObjectURL(thumbPreview);
                      setThumbPreview(f ? URL.createObjectURL(f) : '');
                      if (f) {
                        void materializePickedFile(f).then((buffered) => {
                          if (buffered !== f) {
                            setThumbFile((curr) => (curr === f ? buffered : curr));
                          }
                        });
                      }
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Video Title</label>
                  <input
                    type="text"
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    placeholder="Enter video title"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Artist Name (Custom / Optional)</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={videoArtistName}
                    onChange={(e) => setVideoArtistName(e.target.value)}
                    placeholder={currentProfile.displayName || 'Enter artist name'}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Category</label>
                  <select
                    value={videoCategory}
                    onChange={(e) => setVideoCategory(e.target.value as typeof videoCategory)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="music" className="bg-[#151520] text-white">Music Video</option>
                    <option value="live" className="bg-[#151520] text-white">Live Performance</option>
                    <option value="interview" className="bg-[#151520] text-white">Interview</option>
                    <option value="documentary" className="bg-[#151520] text-white">Documentary</option>
                    <option value="short" className="bg-[#151520] text-white">Short Video</option>
                  </select>
                </div>
              </div>

              {videoSource === 'central_publish' && (
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Visibility</label>
                  <select
                    value={privacyStatus}
                    onChange={(e) => setPrivacyStatus(e.target.value as 'public' | 'unlisted' | 'private')}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="public" className="bg-[#151520] text-white">Public (Live on Zedvevo Videos)</option>
                    <option value="unlisted" className="bg-[#151520] text-white">Unlisted</option>
                    <option value="private" className="bg-[#151520] text-white">Private Draft</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Description</label>
                <textarea
                  value={videoDescription}
                  onChange={(e) => setVideoDescription(e.target.value)}
                  placeholder="Describe this video..."
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm h-20 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>

              {videoSubmitting && (
                <div className="space-y-1">
                  <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                    <div className="bg-gradient-to-r from-[#C8F900] to-[#D946EF] h-full transition-all" style={{ width: `${videoProgress}%` }} />
                  </div>
                  <p className="text-[11px] text-zinc-400 tabular-nums">
                    {videoSource === 'central_publish'
                      ? 'Publishing to Official Zedvevo Videos'
                      : 'Uploading from device'}
                    : {videoProgress}%
                  </p>
                </div>
              )}

              {videoStatusMsg && (
                <div
                  className={`p-3 rounded-xl space-y-2 text-xs font-semibold ${
                    videoStatusMsg.type === 'warning'
                      ? 'bg-amber-500/15 border border-amber-400/35 text-amber-200'
                      : 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex-1 min-w-0">{videoStatusMsg.text}</p>
                    {videoStatusMsg.type === 'warning' && videoStatusMsg.canRetry && (
                      <button
                        type="button"
                        disabled={videoSubmitting}
                        onClick={() =>
                          void executeVideoUploadAndPublish(
                            isAdmin ? null : verifiedVideoProof,
                            { adminDirect: isAdmin }
                          )
                        }
                        className="inline-flex items-center gap-1.5 zed-btn-gold disabled:opacity-60 font-extrabold px-3.5 py-2 rounded-full text-xs shrink-0 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Retry Upload
                      </button>
                    )}
                  </div>
                  {publishedVideoTarget && (
                    <button
                      type="button"
                      onClick={() => openVideoInsideZedvevo({ kind: 'youtube', video: publishedVideoTarget })}
                      className="inline-flex items-center gap-1.5 text-xs font-extrabold zed-btn-icon px-4 py-2 rounded-full"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Watch Inside Zedvevo Cinema
                    </button>
                  )}
                  {!publishedVideoTarget && publishedDirectVideoId && (
                    <button
                      type="button"
                      onClick={() => openVideoInsideZedvevo({ kind: 'zedvevo', id: publishedDirectVideoId })}
                      className="inline-flex items-center gap-1.5 text-xs font-extrabold zed-btn-icon px-4 py-2 rounded-full"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Watch Inside Zedvevo Cinema
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={videoSubmitting}
                className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3.5 rounded-full text-sm transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                {videoSubmitting
                  ? 'Publishing Video...'
                  : isAdmin
                    ? 'Upload & Publish Video Free (Admin)'
                    : verifiedVideoProof
                      ? 'Retry Upload (Already Paid)'
                      : membershipActive
                        ? 'Upload & Publish Video Free (1-Year Member)'
                        : videoFeeZmw <= 0
                          ? 'Continue Free & Upload Video'
                          : `Continue to K${videoFeeZmw} Mobile Money Payment`}
              </button>

              {!isAdmin && (
                <ArtistMembershipBanner
                  feeZmw={annualMembershipFeeZmw}
                  membership={myMembership}
                  membershipActive={membershipActive}
                  freeArtworksRemaining={freeArtworksRemaining}
                  onOpenCheckout={() => setShowMembershipModal(true)}
                  onMembershipUpdated={(updated) => {
                    setMyMembership(updated);
                    setMembershipActive(updated.status === 'active');
                    setFreeArtworksRemaining(Math.max(0, updated.freeArtworksTotal - updated.freeArtworksUsed));
                  }}
                />
              )}
            </form>
          </div>
        </div>
      )}

      {/* CREATOR PHOTOS & SOCIAL POSTS */}
      {studioTab === 'creator_posts' && (
        <div className="max-w-2xl mx-auto space-y-6">
          <form onSubmit={handlePublishStudioPost} className="ios-card p-6 md:p-8 space-y-4">
            <div>
              <h3 className="font-display text-xl font-extrabold text-white flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-[#C8F900]" /> Publish Photo, Short Video or Music Reel
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Post photos, promotional videos, or featured tracks directly to the Zedvevo Community Feed.
              </p>
            </div>

            <textarea
              value={postCaption}
              onChange={(e) => setPostCaption(e.target.value)}
              rows={3}
              placeholder="Write your caption, announcement, or behind-the-scenes story..."
              className="w-full bg-[#151520] border border-white/15 rounded-2xl p-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block bg-[#151520] border border-dashed border-white/15 hover:border-[#C8F900] rounded-2xl p-4 text-center cursor-pointer transition-colors">
                <ImageIcon className="w-5 h-5 text-[#C8F900] mx-auto mb-1" />
                <span className="text-xs font-bold text-white block truncate">
                  {postMediaFile ? postMediaFile.name : 'Select Photo or Video'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setPostMediaFile(f);
                    if (postMediaPreview) URL.revokeObjectURL(postMediaPreview);
                    setPostMediaPreview(f ? URL.createObjectURL(f) : '');
                    if (f) setPostTrackId('');
                  }}
                  className="hidden"
                />
              </label>

              <select
                value={postTrackId}
                onChange={(e) => {
                  setPostTrackId(e.target.value);
                  if (e.target.value) {
                    setPostMediaFile(null);
                    if (postMediaPreview) URL.revokeObjectURL(postMediaPreview);
                    setPostMediaPreview('');
                  }
                }}
                className="bg-[#151520] border border-white/15 rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
              >
                <option value="" className="bg-[#151520] text-white">Attach Song (Optional)</option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id} className="bg-[#151520] text-white">
                    {t.title} — {t.artistName}
                  </option>
                ))}
              </select>
            </div>

            {postMediaPreview && (
              <div className="relative rounded-2xl overflow-hidden border border-white/15 bg-[#05050A]">
                {postMediaFile?.type.startsWith('video/') ? (
                  <video src={postMediaPreview} controls className="w-full max-h-64 object-contain bg-black" />
                ) : (
                  <img src={postMediaPreview} alt="Preview" className="w-full max-h-64 object-cover" />
                )}
              </div>
            )}

            {postSubmitting && postUploadPct > 0 && (
              <div className="space-y-1">
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-[#C8F900] to-[#D946EF]" style={{ width: `${postUploadPct}%` }} />
                </div>
                <p className="text-[11px] text-zinc-400 tabular-nums">Uploading media ({postUploadPct}%)...</p>
              </div>
            )}

            {postMsg && (
              <p className="text-xs font-semibold text-[#C8F900] bg-[#C8F900]/10 border border-[#C8F900]/30 rounded-xl px-4 py-2.5">
                {postMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={postSubmitting || (!postCaption.trim() && !postMediaFile && !postTrackId)}
              className="w-full zed-btn-icon disabled:opacity-50 font-extrabold py-3 rounded-full text-xs inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Send className="w-4 h-4" /> {postSubmitting ? 'Publishing...' : 'Publish to Community Feed'}
            </button>
          </form>

          <div className="ios-card p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-bold text-sm text-white">
                My Feed Posts ({feedPosts.filter((p) => p.userId === firebaseUser.uid).length})
              </h4>
              {feedPosts.filter((p) => p.userId === firebaseUser.uid).length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllFeedPosts((prev) => !prev)}
                  className="text-xs font-bold text-[#C8F900] hover:underline"
                >
                  {showAllFeedPosts ? 'Show Less' : 'Show All'}
                </button>
              )}
            </div>
            {(showAllFeedPosts
              ? feedPosts.filter((p) => p.userId === firebaseUser.uid)
              : feedPosts.filter((p) => p.userId === firebaseUser.uid).slice(0, 8)
            ).map((p) => (
              <div key={p.id} className="p-3 rounded-xl bg-[#151520] border border-white/10 text-xs space-y-1">
                <p className="text-white font-medium line-clamp-2">{p.content}</p>
                <p className="text-[11px] text-zinc-400 tabular-nums">
                  {p.likes} likes · {p.commentsCount} comments · {p.reposts || 0} shares
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RECORD LABEL ARTIST ROSTER */}
      {studioTab === 'label_roster' && (
        <div className="space-y-6">
          {rosterMsg && (
            <div className="bg-[#C8F900]/10 border border-[#C8F900]/30 text-[#C8F900] px-4 py-2.5 rounded-xl text-xs font-semibold">
              {rosterMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-4">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[#C8F900]" /> Signed Label Roster ({managedArtists.length})
              </h3>
              {managedArtists.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  No artists on your roster yet. Add artists from the directory on the right.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {managedArtists.map((artist) => {
                    const aTracks = tracks.filter((t) => t.artistId === artist.uid);
                    const aStreams = aTracks.reduce((sum, t) => sum + t.plays, 0);
                    return (
                      <div key={artist.uid} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10">
                        <div className="flex items-center gap-3 min-w-0">
                          {artist.avatarUrl ? (
                            <SmartImage src={artist.avatarUrl} alt={artist.displayName} fallbackType="avatar" fallbackLabel={artist.displayName} className="w-10 h-10 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#C8F900] text-[#05050A] font-extrabold flex items-center justify-center shrink-0">
                              {artist.displayName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">{artist.displayName}</p>
                            <p className="text-[11px] text-zinc-400 tabular-nums truncate">
                              {aTracks.length} songs · {formatViewsMetric(aStreams)} · {formatFollowersMetric(artist.followersCount)}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={rosterBusyUid === artist.uid}
                          onClick={async () => {
                            setRosterBusyUid(artist.uid);
                            try {
                              await labelRemoveManagedArtist(artist.uid);
                              setRosterMsg(`Removed ${artist.displayName} from label roster.`);
                            } finally {
                              setRosterBusyUid(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-zinc-300 hover:text-rose-300 shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="ios-card p-6 space-y-4">
              <h3 className="font-display text-lg font-extrabold text-white">Add Artists to Roster</h3>
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Search artists by name or genre..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {candidateArtists.slice(0, 20).map((artist) => (
                  <div key={artist.uid} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{artist.displayName}</p>
                      <p className="text-[11px] text-zinc-400 truncate capitalize">
                        {artist.role} · {artist.genre || 'Music'} · {formatFollowersMetric(artist.followersCount)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={rosterBusyUid === artist.uid}
                      onClick={async () => {
                        setRosterBusyUid(artist.uid);
                        try {
                          await labelAddManagedArtist(artist.uid);
                          setRosterMsg(`Added ${artist.displayName} to your label roster.`);
                        } finally {
                          setRosterBusyUid(null);
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-full zed-btn-icon text-xs font-extrabold shrink-0"
                    >
                      + Sign Artist
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MY MUSIC (SONGS + ALBUMS & PLAYLISTS) */}
      {studioTab === 'my_music' && (
        <div className="space-y-6">
          <div className="ios-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-extrabold text-white">
                My Uploaded Songs ({myTracks.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStudioTab('albums')}
                  className="bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold px-4 py-2 rounded-full inline-flex items-center gap-1.5"
                >
                  <Disc3 className="w-3.5 h-3.5 text-[#F0ABFC]" />{' '}
                  {isAdmin || albumFeeZmw <= 0 ? 'Upload Album (Free)' : `Upload Album (K${albumFeeZmw})`}
                </button>
                <button
                  type="button"
                  onClick={() => setStudioTab('upload_music')}
                  className="zed-btn-gold text-xs font-extrabold px-4 py-2 rounded-full inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />{' '}
                  {isAdmin || songFeeZmw <= 0 ? 'New Song (Free)' : `New Song (K${songFeeZmw})`}
                </button>
              </div>
            </div>

            {myTracks.length === 0 ? (
              <p className="text-xs text-zinc-400">You have not uploaded any songs yet.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {myTracks.map((track) => (
                  <div key={track.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => playTrack(track, myTracks)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                    >
                      <SmartImage src={track.coverUrl} alt={track.title} fallbackType="music" className="w-12 h-12 rounded-xl object-cover shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-white group-hover:text-[#C8F900] transition-colors truncate">{track.title}</p>
                        <p className="text-xs text-zinc-400 tabular-nums flex flex-wrap items-center gap-1.5">
                          <span>{track.genre}</span>
                          <span>·</span>
                          <span>{formatViewsMetric(track.plays)}</span>
                          <span>·</span>
                          <span>{formatLikesMetric(track.likes)}</span>
                          <span>·</span>
                          <span>{track.isPublished ? 'Published' : 'Draft'}</span>
                          {(track.createdAt || track.releaseDate) && (
                            <>
                              <span>·</span>
                              <span>{formatReleasedAgo(track.createdAt, track.releaseDate)}</span>
                            </>
                          )}
                          <span>·</span>
                          <span className={track.jingleApplied ? 'text-[#FACC15] font-semibold' : 'text-amber-300 font-semibold'}>
                            {track.jingleApplied ? 'Jingle Applied' : 'Pending Jingle'}
                          </span>
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => playTrack(track, myTracks)}
                        className="px-3.5 py-1.5 rounded-full zed-btn-icon text-xs font-extrabold inline-flex items-center gap-1"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Play
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditTrackModal(track)}
                        className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {albumMsg && (
            <div className="bg-[#C8F900]/10 border border-[#C8F900]/30 text-[#C8F900] px-4 py-3 rounded-2xl text-xs font-semibold flex justify-between">
              <span>{albumMsg}</span>
              <button type="button" onClick={() => setAlbumMsg('')} className="text-white hover:underline font-bold">
                Dismiss
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Create Album */}
            <form onSubmit={handleCreateAlbum} className="ios-card p-6 space-y-4">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Disc className="w-5 h-5 text-[#C8F900]" /> Create Album / EP
              </h3>
              <input
                type="text"
                required
                value={albumTitle}
                onChange={(e) => setAlbumTitle(e.target.value)}
                placeholder="Album Title"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={albumGenre}
                  onChange={(e) => setAlbumGenre(e.target.value)}
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                >
                  <option value="Afro-Pop" className="bg-[#151520] text-white">Afro-Pop</option>
                  <option value="Hip Hop" className="bg-[#151520] text-white">Hip Hop</option>
                  <option value="Zed Beats" className="bg-[#151520] text-white">Zed Beats</option>
                  <option value="Gospel" className="bg-[#151520] text-white">Gospel</option>
                  <option value="Amapiano" className="bg-[#151520] text-white">Amapiano</option>
                  <option value="Afro-Soul" className="bg-[#151520] text-white">Afro-Soul</option>
                </select>
                <input
                  type="date"
                  value={albumReleaseDate}
                  onChange={(e) => setAlbumReleaseDate(e.target.value)}
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <textarea
                value={albumDescription}
                onChange={(e) => setAlbumDescription(e.target.value)}
                placeholder="Album story or credits..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2 text-sm h-20 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <label className="block bg-[#151520] border border-dashed border-white/15 hover:border-[#C8F900] rounded-xl p-3 text-center text-xs font-bold text-white cursor-pointer transition-colors">
                {albumCoverFile ? albumCoverFile.name : 'Upload Album Cover Art (Optional · Auto-Generated if Empty)'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setAlbumCoverFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              {myTracks.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-zinc-200">Include Uploaded Tracks</p>
                  <div className="max-h-36 overflow-y-auto space-y-1 bg-[#151520] p-2.5 rounded-xl border border-white/10">
                    {myTracks.map((t) => (
                      <label key={t.id} className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={albumSelectedTrackIds.includes(t.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setAlbumSelectedTrackIds((prev) => [...prev, t.id]);
                            } else {
                              setAlbumSelectedTrackIds((prev) => prev.filter((id) => id !== t.id));
                            }
                          }}
                          className="accent-[#C8F900]"
                        />
                        <span className="truncate">{t.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={albumSubmitting}
                className="w-full zed-btn-icon font-extrabold py-2.5 rounded-full text-xs transition-colors"
              >
                {albumSubmitting ? 'Creating Album...' : 'Publish Album'}
              </button>
            </form>

            {/* Create Playlist */}
            <form onSubmit={handleCreatePlaylist} className="ios-card p-6 space-y-4">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <ListMusic className="w-5 h-5 text-[#F0ABFC]" /> Create Artist Playlist
              </h3>
              <input
                type="text"
                required
                value={playlistTitle}
                onChange={(e) => setPlaylistTitle(e.target.value)}
                placeholder="Playlist Name (e.g. Best of Lusaka)"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <textarea
                value={playlistDesc}
                onChange={(e) => setPlaylistDesc(e.target.value)}
                placeholder="Playlist description..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2 text-sm h-20 resize-none text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={playlistPublic}
                  onChange={(e) => setPlaylistPublic(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Public playlist (visible across Zedvevo Music)
              </label>

              {myTracks.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-zinc-200">Select Tracks</p>
                  <div className="max-h-36 overflow-y-auto space-y-1 bg-[#151520] p-2.5 rounded-xl border border-white/10">
                    {myTracks.map((t) => (
                      <label key={t.id} className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={playlistSelectedTracks.includes(t.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setPlaylistSelectedTracks((prev) => [...prev, t.id]);
                            } else {
                              setPlaylistSelectedTracks((prev) => prev.filter((id) => id !== t.id));
                            }
                          }}
                          className="accent-[#C8F900]"
                        />
                        <span className="truncate">{t.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={playlistSubmitting}
                className="w-full zed-btn-icon font-extrabold py-2.5 rounded-full text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" /> {playlistSubmitting ? 'Creating...' : 'Create Playlist'}
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-white">My Albums ({myAlbums.length})</h4>
              {myAlbums.length === 0 ? (
                <p className="text-xs text-zinc-400">No albums published yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {myAlbums.map((alb) => (
                    <div key={alb.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <SmartImage src={alb.coverUrl} alt={alb.title} fallbackType="music" className="w-11 h-11 rounded-xl object-cover" />
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-white truncate">{alb.title}</p>
                          <p className="text-[11px] text-zinc-400">
                            {alb.trackIds.length} songs · {formatReleasedAgo(alb.createdAt, alb.releaseDate) || alb.releaseDate}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteAlbum(alb.id)}
                        className="p-2 text-zinc-400 hover:text-rose-400"
                        title="Delete Album"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-white">My Playlists ({myPlaylists.length})</h4>
              {myPlaylists.length === 0 ? (
                <p className="text-xs text-zinc-400">No playlists created yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {myPlaylists.map((pl) => (
                    <div key={pl.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-white truncate">{pl.title}</p>
                        <p className="text-[11px] text-zinc-400">
                          {pl.trackIds.length} songs · {pl.isPublic ? 'Public' : 'Private'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deletePlaylist(pl.id)}
                        className="p-2 text-zinc-400 hover:text-rose-400"
                        title="Delete Playlist"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MY VIDEOS */}
      {studioTab === 'albums' && <AlbumStudioPanel />}

      {studioTab === 'my_videos' && (
        <div className="space-y-6">
          <div className="ios-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-extrabold text-white">
                My Uploaded Videos ({myVideos.length})
              </h3>
              <button
                type="button"
                onClick={() => setStudioTab('upload_video')}
                className="zed-btn-gold text-xs font-extrabold px-4 py-2 rounded-full inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />{' '}
                {isAdmin || videoFeeZmw <= 0 ? 'New Video (Free)' : `New Video (K${videoFeeZmw})`}
              </button>
            </div>
            {myVideos.length === 0 ? (
              <p className="text-xs text-zinc-400">No videos published yet.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {myVideos.map((v) => (
                  <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <SmartImage src={v.thumbnailUrl} youtubeId={v.youtubeId} alt={v.title} fallbackType="video" className="w-16 h-10 rounded-lg object-cover" />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-white truncate">{v.title}</p>
                        <p className="text-xs text-zinc-400 tabular-nums">
                          {v.category} · {formatViewsMetric(v.views)} · {formatReleasedAgo(v.createdAt, v.releaseDate) || 'Zedvevo Videos'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openVideoInsideZedvevo({ kind: 'zedvevo', id: v.id })}
                        className="px-3.5 py-1.5 rounded-full zed-btn-icon text-xs font-extrabold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Watch in Zedvevo
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditVideoModal(v)}
                        className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {(myUploadJobs.length > 0 || myUploadHistory.length > 0) && (
            <div className="ios-card p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display font-extrabold text-sm text-white">
                  Central @ZedvevoVideos Publishing Status ({myUploadJobs.length})
                </h4>
                {myUploadJobs.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllUploadJobs((prev) => !prev)}
                    className="text-xs font-bold text-[#C8F900] hover:underline"
                  >
                    {showAllUploadJobs ? 'Show Less' : 'Show All'}
                  </button>
                )}
              </div>
              {myUploadJobs.length > 0 && (
                <div className="divide-y divide-white/10">
                  {(showAllUploadJobs ? myUploadJobs : myUploadJobs.slice(0, 8)).map((job) => (
                    <div key={job.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{job.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {job.status === 'failed'
                            ? job.errorMessage || 'Queued for administrator retry'
                            : job.status === 'completed'
                              ? 'Published to Official Zedvevo Videos'
                              : `Uploading (${job.progress}%)...`}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                          job.status === 'completed'
                            ? 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                            : job.status === 'failed'
                              ? 'bg-amber-500/15 border border-amber-400/35 text-amber-200'
                              : 'bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC]'
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* FOLLOWERS TAB */}
      {studioTab === 'followers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="ios-card p-6 space-y-4">
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-[#C8F900]" /> Followers (
              {formatCompactMetric(
                Array.isArray(currentProfile.followerIds)
                  ? followersList.length
                  : currentProfile.followersCount || followersList.length
              )}
              )
            </h3>
            {loadingFollowers ? (
              <p className="text-xs text-zinc-400">Loading followers...</p>
            ) : followersList.length === 0 ? (
              <p className="text-xs text-zinc-400">No followers yet. Share your music &amp; videos to grow your audience.</p>
            ) : (
              <div className="space-y-2.5">
                {followersList.map((person) => {
                  const isFollowing = followedArtistIds.has(person.uid);
                  return (
                    <div key={person.uid} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10">
                      <div className="flex items-center gap-3 min-w-0">
                        {person.avatarUrl ? (
                          <SmartImage src={person.avatarUrl} alt={person.displayName} fallbackType="avatar" fallbackLabel={person.displayName} className="w-10 h-10 rounded-full object-cover shrink-0" />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#C8F900] text-[#05050A] font-extrabold flex items-center justify-center shrink-0">
                            {person.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{person.displayName}</p>
                          <p className="text-[11px] text-zinc-400 capitalize truncate">{person.role}</p>
                        </div>
                      </div>
                      {person.uid !== currentProfile.uid && (
                        <button
                          type="button"
                          onClick={() => void toggleFollowArtist(person.uid)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 ${
                            isFollowing ? 'bg-white/10 border border-white/15 text-zinc-200' : 'zed-btn-gold font-extrabold'
                          }`}
                        >
                          {isFollowing ? 'Unfollow' : 'Follow'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="ios-card p-6 space-y-4">
            <h3 className="font-display text-lg font-extrabold text-white">
              Following ({followingList.length})
            </h3>
            {loadingFollowers ? (
              <p className="text-xs text-zinc-400">Loading following...</p>
            ) : followingList.length === 0 ? (
              <p className="text-xs text-zinc-400">You are not following any artists yet.</p>
            ) : (
              <div className="space-y-2.5">
                {followingList.map((person) => {
                  const isFollowing = followedArtistIds.has(person.uid);
                  return (
                    <div key={person.uid} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10">
                      <div className="flex items-center gap-3 min-w-0">
                        {person.avatarUrl ? (
                          <SmartImage src={person.avatarUrl} alt={person.displayName} fallbackType="avatar" fallbackLabel={person.displayName} className="w-10 h-10 rounded-full object-cover shrink-0" />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#C8F900] text-[#05050A] font-extrabold flex items-center justify-center shrink-0">
                            {person.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{person.displayName}</p>
                          <p className="text-[11px] text-zinc-400 capitalize truncate">{person.role}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleFollowArtist(person.uid)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 ${
                          isFollowing ? 'bg-white/10 border border-white/15 text-zinc-200' : 'zed-btn-gold font-extrabold'
                        }`}
                      >
                        {isFollowing ? 'Unfollow' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PROFILE SETTINGS */}
      {studioTab === 'settings' && (
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="ios-card p-6 md:p-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-xl font-extrabold text-white">Edit Artist / Creator Profile</h3>
                <p className="text-xs text-zinc-400">Preview your updated public profile before saving changes.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowProfilePreview(true)}
                className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs px-4 py-2 rounded-full inline-flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5 text-[#C8F900]" /> Preview Profile
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block bg-[#151520] border border-dashed border-white/15 hover:border-[#C8F900] rounded-2xl p-3 text-center cursor-pointer transition-colors">
                  <span className="text-xs font-bold text-white block truncate">
                    {avatarFile ? avatarFile.name : 'Upload Avatar From Device'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setAvatarFile(f);
                      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
                      setAvatarPreview(f ? URL.createObjectURL(f) : '');
                    }}
                    className="hidden"
                  />
                </label>
                <label className="block bg-[#151520] border border-dashed border-white/15 hover:border-[#C8F900] rounded-2xl p-3 text-center cursor-pointer transition-colors">
                  <span className="text-xs font-bold text-white block truncate">
                    {coverProfileFile ? coverProfileFile.name : 'Upload Cover Image From Device'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setCoverProfileFile(f);
                      if (coverProfilePreview) URL.revokeObjectURL(coverProfilePreview);
                      setCoverProfilePreview(f ? URL.createObjectURL(f) : '');
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Artist / Display Name</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Username Handle</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. yomapsmusic"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Country</label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="Zambia"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Lusaka"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Location Display</label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Lusaka, Zambia"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Primary Genre / Category</label>
                  <input
                    type="text"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    placeholder="e.g. Afro-Pop"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Booking Email (Public)</label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="bookings@artist.com"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Booking Phone (Public)</label>
                  <input
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+260..."
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Biography</label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-4 py-2.5 text-sm h-24 resize-none text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="Website URL"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <input
                  type="text"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  placeholder="Instagram"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <input
                  type="text"
                  value={tiktok}
                  onChange={(e) => setTiktok(e.target.value)}
                  placeholder="TikTok"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <input
                  type="text"
                  value={facebook}
                  onChange={(e) => setFacebook(e.target.value)}
                  placeholder="Facebook"
                  className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>

              {profileMsg && <p className="text-xs font-semibold text-emerald-300">{profileMsg}</p>}

              <button
                type="submit"
                disabled={profileSaving}
                className="w-full zed-btn-icon font-extrabold py-3 rounded-full text-xs transition-colors"
              >
                {profileSaving ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          </div>

          <form onSubmit={handleSecureEmailChange} className="ios-card p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#C8F900]" /> Account Sign-In Email &amp; Security
              </h4>
              {isPasswordProvider && (
                <button
                  type="button"
                  onClick={() => void handlePasswordReset()}
                  className="bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold px-3.5 py-2 rounded-full text-xs inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#C8F900]" /> Send Password Reset Email
                </button>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              Signed in as <strong className="text-white">{firebaseUser.email}</strong>.
            </p>
            {resetMsg && (
              <p className="text-xs font-semibold text-[#C8F900] bg-[#C8F900]/10 border border-[#C8F900]/30 rounded-xl px-4 py-2.5">
                {resetMsg}
              </p>
            )}
            {emailMsg && (
              <p className="text-xs font-semibold text-[#C8F900] bg-[#C8F900]/10 border border-[#C8F900]/30 rounded-xl px-4 py-2.5 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#C8F900] shrink-0" /> {emailMsg}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 focus-within:border-[#C8F900]">
                <Mail className="w-4 h-4 text-zinc-400" />
                <input
                  type="email"
                  required
                  value={newAuthEmail}
                  onChange={(e) => setNewAuthEmail(e.target.value)}
                  placeholder="New verified email address..."
                  className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                />
              </div>
              {isPasswordProvider && (
                <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 focus-within:border-[#C8F900]">
                  <KeyRound className="w-4 h-4 text-zinc-400" />
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password..."
                    className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>
              )}
            </div>
            <button
              type="submit"
              disabled={emailSaving}
              className="zed-btn-gold font-extrabold px-5 py-2.5 rounded-full text-xs transition-colors"
            >
              {emailSaving ? 'Verifying...' : 'Update Sign-In Email'}
            </button>
          </form>
        </div>
      )}

      {/* UPLOAD HISTORY */}
      {studioTab === 'upload_history' && (
        <div className="ios-card p-6 space-y-5">
          <div>
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <History className="w-5 h-5 text-[#C8F900]" /> Upload History ({myUploadRecords.length})
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Track every song and video upload session, linked payment reference, and publishing result.
            </p>
          </div>

          {myUploadRecords.length === 0 && myUploadHistory.length === 0 ? (
            <p className="text-xs text-zinc-400">No upload attempts recorded yet.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {myUploadRecords.map((rec) => (
                <div key={rec.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-white truncate">
                      {rec.title} <span className="text-zinc-400 uppercase">({rec.uploadType})</span>
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {rec.paymentReference ? `Ref: ${rec.paymentReference}` : `Session: ${rec.id}`}
                      {rec.errorMessage ? ` · ${rec.errorMessage}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white">K{rec.feeZmw}</span>
                    <span
                      className={`px-2.5 py-1 rounded-full font-bold text-[11px] capitalize ${
                        rec.status === 'published'
                          ? 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                          : rec.status === 'failed'
                            ? 'bg-rose-500/15 border border-rose-400/35 text-rose-200'
                            : 'bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC]'
                      }`}
                    >
                      {rec.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              ))}
              {myUploadHistory.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-white truncate">{item.title} (YouTube Central)</p>
                    <p className="text-[11px] text-zinc-400">{item.youtubeId || item.errorMessage || ''}</p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full font-bold text-[11px] ${
                      item.status === 'completed'
                        ? 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                        : 'bg-amber-500/15 border border-amber-400/35 text-amber-200'
                    }`}
                  >
                    {item.status === 'completed' ? 'Published' : 'Needs Retry'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PAYMENT HISTORY (K12 MOBILE MONEY RECEIPTS) */}
      {studioTab === 'payment_history' && (() => {
        const mergedPaymentsMap = new Map<string, {
          id: string;
          paymentReference: string;
          uploadType: 'song' | 'video';
          title?: string;
          amount: number;
          currency: string;
          paymentMethod: string;
          phoneNumber: string;
          status: string;
          workflowStatus: string;
          failureReason?: string;
          statusMessage?: string;
          mediaError?: string;
          ts: number;
        }>();
        for (const p of myUploadPayments) {
          mergedPaymentsMap.set(p.paymentReference, {
            id: p.id,
            paymentReference: p.paymentReference,
            uploadType: p.uploadType,
            title: p.title,
            amount: p.amount,
            currency: p.currency,
            paymentMethod: p.paymentMethod,
            phoneNumber: p.phoneNumber,
            status: p.status,
            workflowStatus:
              p.workflowStatus ||
              (p.status === 'paid' ? 'PAYMENT_SUCCESSFUL' : p.status === 'pending' ? 'PENDING_PAYMENT' : 'PAYMENT_FAILED'),
            failureReason: p.failureReason,
            statusMessage: p.statusMessage,
            mediaError: p.mediaError,
            ts: toMillis(p.verifiedAt || p.updatedAt || p.createdAt),
          });
        }
        for (const sp of serverMyPayments) {
          mergedPaymentsMap.set(sp.paymentReference, {
            id: sp.id,
            paymentReference: sp.paymentReference,
            uploadType: sp.uploadType,
            title: sp.title,
            amount: sp.amount,
            currency: sp.currency,
            paymentMethod: sp.paymentMethod,
            phoneNumber: sp.phoneNumber,
            status: sp.status,
            workflowStatus: sp.workflowStatus,
            failureReason: sp.failureReason,
            statusMessage: sp.statusMessage,
            mediaError: sp.mediaError,
            ts: toMillis(sp.verifiedAt || sp.updatedAt || sp.createdAt),
          });
        }
        const mergedPayments = Array.from(mergedPaymentsMap.values()).sort((a, b) => b.ts - a.ts);

        return (
          <div className="ios-card p-6 space-y-5">
            <div>
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Receipt className="w-5 h-5 text-[#C8F900]" /> Mobile Money Payment History ({mergedPayments.length})
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Live Lipila Mobile Money upload fee receipts synced directly with the database.
              </p>
            </div>

            {mergedPayments.length === 0 ? (
              <p className="text-xs text-zinc-400">No Mobile Money upload payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {mergedPayments.map((pay) => {
                  const isFailed = ['insufficient_funds', 'failed', 'declined', 'cancelled', 'timeout'].includes(pay.status);
                  return (
                    <div key={pay.paymentReference} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          {pay.title || `${pay.uploadType} upload`} · K{pay.amount} {pay.currency}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {pay.paymentMethod} ({pay.phoneNumber}) · Ref: <span className="font-mono text-zinc-300">{pay.paymentReference}</span>
                          {pay.ts > 0 ? ` · ${new Date(pay.ts).toLocaleString()}` : ''}
                        </p>
                        {(pay.failureReason || pay.mediaError || pay.statusMessage) && (
                          <p className={`text-[11px] mt-0.5 ${isFailed || pay.mediaError ? 'text-rose-300 font-semibold' : 'text-zinc-400'}`}>
                            {pay.failureReason || pay.mediaError || pay.statusMessage}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-full font-extrabold text-[10px] uppercase tracking-wider ${
                            pay.status === 'paid'
                              ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                              : isFailed
                                ? 'bg-rose-500/20 border border-rose-400/40 text-rose-200'
                                : 'bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC]'
                          }`}
                        >
                          {pay.status === 'paid' ? 'SUCCESSFUL' : isFailed ? 'FAILED' : pay.status.replace('_', ' ')}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-zinc-400">
                          {pay.workflowStatus}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* MONETIZATION – COMING SOON */}
      {studioTab === 'monetization' && (
        <div className="ios-card p-8 md:p-12 max-w-2xl mx-auto text-center space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC] flex items-center justify-center mx-auto">
            <Sparkles className="w-8 h-8" />
          </div>
          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#C8F900]">COMING SOON</p>
          <h3 className="font-display text-2xl md:text-3xl font-extrabold text-white">
            ARTIST MONETIZATION
          </h3>
          <p className="text-sm text-zinc-400 max-w-md mx-auto leading-relaxed">
            We are preparing new monetization opportunities for Zedvevo artists. Stay connected. More opportunities are coming soon.
          </p>
        </div>
      )}

      {/* Lipila K12 Mobile Money Checkout Modal (transforms into live Upload Progress once verified) */}
      {activeCheckout && (
        <PaymentModal
          uploadType={activeCheckout.uploadType}
          uploadId={activeCheckout.uploadId}
          title={activeCheckout.title}
          uploadProgress={
            activeCheckout.uploadType === 'song'
              ? {
                  submitting: musicSubmitting,
                  progress: musicProgress,
                  stepLabel: musicStepLabel || 'Uploading song and cover artwork...',
                  statusMsg: musicStatusMsg,
                  onCancelUpload: () => musicUploadAbortRef.current?.abort(),
                  onRetryUpload: () =>
                    void executeSongProcessingAndPublish(verifiedSongProofRef.current, { adminDirect: isAdmin }),
                  onClose: () => setActiveCheckout(null),
                }
              : {
                  submitting: videoSubmitting,
                  progress: videoProgress,
                  stepLabel: 'Uploading & publishing video...',
                  statusMsg: videoStatusMsg
                    ? {
                        type: videoStatusMsg.type,
                        text: videoStatusMsg.text,
                        canRetry: videoStatusMsg.canRetry,
                      }
                    : null,
                  onRetryUpload: () =>
                    void executeVideoUploadAndPublish(verifiedVideoProofRef.current || verifiedVideoProof, { adminDirect: isAdmin }),
                  onClose: () => setActiveCheckout(null),
                }
          }
          onVerified={handlePaymentVerified}
          onFailed={handlePaymentFailed}
          onCancel={() => {
            if (!musicSubmitting && !videoSubmitting) {
              setActiveCheckout(null);
            }
          }}
        />
      )}

      {/* Full-Screen Uploading Loading Page fallback for resumed paid uploads or direct admin uploads */}
      {!activeCheckout && (musicSubmitting || videoSubmitting) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Uploading release"
          className="fixed inset-0 z-[90] zed-obsidian-backdrop text-white flex items-center justify-center p-5 overflow-y-auto"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#11111A]/95 backdrop-blur-2xl border border-[#C8F900]/30 shadow-[0_32px_64px_-16px_rgba(0,0,0,0.85)] p-7 sm:p-8 text-center space-y-6">
            <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border-4 border-white/10" />
              <div className="absolute inset-0 rounded-full border-4 border-transparent border-t-[#C8F900] border-r-[#D946EF] animate-spin" />
              <div className="w-16 h-16 rounded-full bg-[#C8F900]/15 border border-[#C8F900]/40 flex items-center justify-center">
                <UploadCloud className="w-8 h-8 text-[#C8F900]" />
              </div>
            </div>
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{isAdmin ? 'Admin Free Upload Verified' : 'Payment Verified'}</span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                Uploading Your {musicSubmitting ? 'Song' : 'Video'}...
              </h2>
              <p className="text-sm font-semibold text-zinc-200 truncate">
                {musicSubmitting ? songTitle || 'Song Release' : videoTitle || 'Video Release'}
              </p>
              {(musicSubmitting ? verifiedSongProofRef.current?.paymentReference : verifiedVideoProofRef.current?.paymentReference) && (
                <p className="text-[11px] font-mono text-zinc-400 break-all">
                  Ref: {musicSubmitting ? verifiedSongProofRef.current?.paymentReference : verifiedVideoProofRef.current?.paymentReference}
                </p>
              )}
            </div>
            <div className="rounded-2xl bg-[#151520] border border-white/10 p-4 space-y-3 text-left">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="text-zinc-200 truncate">
                  {musicSubmitting
                    ? musicStepLabel || 'Uploading song and cover artwork...'
                    : 'Uploading & publishing video...'}
                </span>
                <span className="text-[#C8F900] font-extrabold tabular-nums shrink-0">
                  {Math.max(4, Math.min(100, Math.round(musicSubmitting ? musicProgress : videoProgress)))}%
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300 bg-gradient-to-r from-[#C8F900] via-[#D946EF] to-[#9333EA]"
                  style={{
                    width: `${Math.max(4, Math.min(100, Math.round(musicSubmitting ? musicProgress : videoProgress)))}%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Please keep this page open until your upload finishes. Once complete, the app will automatically refresh so you can copy and share your link.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* K250 1-Year Artist Membership Checkout Modal */}
      {showMembershipModal && (
        <MembershipPaymentModal
          feeZmw={annualMembershipFeeZmw}
          displayName={currentProfile?.displayName || firebaseUser?.email || 'Artist'}
          onActivated={(membership) => {
            if (membership) {
              setMyMembership(membership);
              setMembershipActive(true);
              setFreeArtworksRemaining(Math.max(0, membership.freeArtworksTotal - membership.freeArtworksUsed));
            }
            void refreshMyMembership();
          }}
          onClose={() => setShowMembershipModal(false)}
        />
      )}

      {/* Live Profile Preview Modal */}
      {showProfilePreview && (
        <div className="fixed inset-0 z-50 bg-[#05050A]/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="ios-sheet max-w-lg w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <h4 className="font-display font-bold text-sm text-white">Profile Preview</h4>
              <button
                type="button"
                onClick={() => setShowProfilePreview(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-32 zed-discover-gradient relative overflow-hidden">
              <SmartImage
                src={coverProfilePreview || currentProfile.coverUrl || heroStudioImg}
                fallbackSrc={heroStudioImg}
                alt="Profile cover preview"
                fallbackType="banner"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#05050A]/85 via-transparent to-transparent" />
            </div>
            <div className="px-6 pb-6 -mt-10 space-y-3 relative">
              <div className="flex items-end gap-3">
                {avatarPreview || currentProfile.avatarUrl ? (
                  <SmartImage
                    src={avatarPreview || currentProfile.avatarUrl}
                    alt={displayName}
                    fallbackType="avatar"
                    fallbackLabel={displayName}
                    className="w-20 h-20 rounded-2xl object-cover ring-4 ring-[#11111A] shadow-lg bg-[#151520]"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-[#C8F900] text-[#05050A] font-extrabold text-2xl flex items-center justify-center ring-4 ring-[#11111A] shadow-lg">
                    {(displayName || 'Z').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="pb-1">
                  <h3 className="font-display font-extrabold text-lg text-white">
                    {displayName || currentProfile.displayName}
                  </h3>
                  {username && <p className="text-xs font-semibold text-[#C8F900]">@{username.replace(/^@/, '')}</p>}
                </div>
              </div>

              <div className="text-xs text-zinc-400 flex flex-wrap gap-3">
                {genre && <span>{genre}</span>}
                {(location || city || country) && <span>{location || [city, country].filter(Boolean).join(', ')}</span>}
              </div>

              <p className="text-xs text-zinc-200 bg-[#151520] border border-white/10 p-3.5 rounded-2xl">
                {bio || 'No biography entered yet.'}
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProfilePreview(false)}
                  className="px-4 py-2 rounded-full bg-white/10 border border-white/15 text-zinc-200 text-xs font-bold"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={profileSaving}
                  onClick={() => void handleSaveProfile()}
                  className="px-5 py-2 rounded-full zed-btn-icon text-xs font-extrabold"
                >
                  {profileSaving ? 'Saving...' : 'Confirm & Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Song Modal */}
      {editingTrack && (
        <div className="fixed inset-0 z-50 bg-[#05050A]/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTrackEdit}
            className="ios-sheet max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C8F900]" /> Edit Release Details
              </h3>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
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
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Genre</label>
                <input
                  type="text"
                  value={editGenre}
                  onChange={(e) => setEditGenre(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Featuring</label>
                <input
                  type="text"
                  value={editFeaturing}
                  onChange={(e) => setEditFeaturing(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Producer</label>
                <input
                  type="text"
                  value={editProducer}
                  onChange={(e) => setEditProducer(e.target.value)}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">Album</label>
                {myAlbums.length > 0 ? (
                  <select
                    value={editAlbumId}
                    onChange={(e) => setEditAlbumId(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="" className="bg-[#151520] text-white">None</option>
                    {myAlbums.map((a) => (
                      <option key={a.id} value={a.id} className="bg-[#151520] text-white">
                        {a.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={editAlbumName}
                    onChange={(e) => setEditAlbumName(e.target.value)}
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
                  />
                )}
              </div>
            </div>

            <label className="block bg-[#151520] border border-dashed border-white/15 hover:border-[#C8F900] rounded-xl p-3 text-center text-xs font-bold text-white cursor-pointer transition-colors">
              {editCoverFile ? editCoverFile.name : 'Replace Cover Artwork (Optional)'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setEditCoverFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>

            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Lyrics</label>
              <textarea
                value={editLyrics}
                onChange={(e) => setEditLyrics(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm h-24 resize-none text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsPublished}
                  onChange={(e) => setEditIsPublished(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Published in Zedvevo catalog
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editDownloadPermitted}
                  onChange={(e) => setEditDownloadPermitted(e.target.checked)}
                  className="accent-[#C8F900]"
                />
                Allow branded MP3 downloads
              </label>
            </div>

            <button
              type="submit"
              disabled={editSaving}
              className="w-full zed-btn-icon font-extrabold py-3 rounded-full text-xs transition-colors"
            >
              {editSaving ? 'Saving Changes...' : 'Save Release Updates'}
            </button>
          </form>
        </div>
      )}

      {/* Edit Video Modal */}
      {editingVideo && (
        <div className="fixed inset-0 z-50 bg-[#05050A]/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveVideoEdit}
            className="ios-sheet max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Video className="w-4 h-4 text-[#C8F900]" /> Edit Video Details &amp; Thumbnail
              </h3>
              <button
                type="button"
                onClick={() => setEditingVideo(null)}
                className="text-xs font-bold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Video Title</label>
              <input
                type="text"
                required
                value={editVideoTitle}
                onChange={(e) => setEditVideoTitle(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Category</label>
              <select
                value={editVideoCategory}
                onChange={(e) => setEditVideoCategory(e.target.value as VideoItem['category'])}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#C8F900]"
              >
                <option value="music" className="bg-[#151520] text-white">Music Video</option>
                <option value="live" className="bg-[#151520] text-white">Live Performance</option>
                <option value="interview" className="bg-[#151520] text-white">Interview</option>
                <option value="documentary" className="bg-[#151520] text-white">Documentary</option>
                <option value="short" className="bg-[#151520] text-white">Short Video</option>
              </select>
            </div>

            <label className="block bg-[#151520] border border-dashed border-white/15 hover:border-[#C8F900] rounded-xl p-3 text-center text-xs font-bold text-white cursor-pointer space-y-2 transition-colors">
              {editVideoThumbPreview ? (
                <img
                  src={editVideoThumbPreview}
                  alt="Updated thumbnail preview"
                  className="w-32 h-18 rounded-lg object-cover mx-auto aspect-video"
                />
              ) : (
                <SmartImage
                  src={editingVideo.thumbnailUrl}
                  alt={editingVideo.title}
                  youtubeId={editingVideo.youtubeId}
                  fallbackType="video"
                  variant="landscape"
                  className="w-32 h-18 rounded-lg object-cover mx-auto aspect-video"
                />
              )}
              <span className="block truncate">
                {editVideoThumbFile ? editVideoThumbFile.name : 'Replace Video Thumbnail (Optional · Auto 1280×720 & 1200×630)'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setEditVideoThumbFile(f);
                  if (editVideoThumbPreview) URL.revokeObjectURL(editVideoThumbPreview);
                  setEditVideoThumbPreview(f ? URL.createObjectURL(f) : '');
                }}
                className="hidden"
              />
            </label>

            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1">Description</label>
              <textarea
                value={editVideoDescription}
                onChange={(e) => setEditVideoDescription(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-sm h-24 resize-none text-white focus:outline-none focus:border-[#C8F900]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={editVideoIsPublished}
                onChange={(e) => setEditVideoIsPublished(e.target.checked)}
                className="accent-[#C8F900]"
              />
              Published in Zedvevo Videos catalog
            </label>

            <button
              type="submit"
              disabled={editVideoSaving}
              className="w-full zed-btn-icon font-extrabold py-3 rounded-full text-xs transition-colors"
            >
              {editVideoSaving ? 'Optimizing Thumbnail & Saving...' : 'Save Video Updates'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
