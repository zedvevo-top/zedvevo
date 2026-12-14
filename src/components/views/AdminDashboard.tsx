import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import { useZedvevo, DEFAULT_HOMEPAGE_SECTIONS, toMillis } from '../../context/ZedvevoContext';
import {
  uploadDeviceFile,
  generateDefaultJingle,
  readMediaDuration,
  fetchAdminLipilaLedger,
  adminReconcileLipilaReference,
} from '../../services/uploadService';
import { SandboxedAdCodeFrame } from '../AdSlot';
import {
  AccountRole,
  AdvertisementFormat,
  AdvertisementItem,
  AdvertisementPlacement,
  DeviceTargeting,
  HomepageSectionConfig,
  MusicTrack,
  PodcastShow,
  WeeklyTopSongEntry,
} from '../../types';

export const AdminDashboard: React.FC = () => {
  const {
    isAdmin,
    profiles,
    allUsers,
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
    advertisements,
    adAnalyticsEvents,
    heroBanners,
    uploadPayments,
    adminSettings,
    jingleSettings,
    audioProcessingJobs,
    downloadRecords,
    adminLogs,
    adminConnectOfficialYouTube,
    adminDisconnectOfficialYouTube,
    adminRetryYouTubeJob,
    fetchOfficialChannelVideos,
    adminSetTrackFlags,
    adminSetVideoFlags,
    adminSetAlbumFeatured,
    adminSetPlaylistEditorial,
    adminDeleteContent,
    adminVerifyArtist,
    adminSetProfileFeatured,
    adminSetUserSuspended,
    adminSetUserRole,
    adminSaveJingleSettings,
    adminReprocessTrackJingle,
    adminCreateHeroBanner,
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
    | 'youtube_central'
    | 'podcasts'
    | 'top5'
    | 'ads'
    | 'branding'
    | 'homepage'
    | 'jingle'
    | 'content'
    | 'users'
    | 'finance'
    | 'logs'
  >('overview');
  const [statusMessage, setStatusMessage] = useState('');

  // Official @ZedvevoVideos state
  const [ytConnecting, setYtConnecting] = useState(false);
  const [ytSyncing, setYtSyncing] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);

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
  const [adProvider, setAdProvider] = useState<'Direct' | 'Adsterra' | 'Google AdSense'>('Direct');
  const [adPlacement, setAdPlacement] = useState<AdvertisementPlacement>('homepage_hero');
  const [adMediaType, setAdMediaType] = useState<'image' | 'video' | 'html' | 'script'>('image');
  const [adFormat, setAdFormat] = useState<AdvertisementFormat>('banner');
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
      amount: number;
      currency: string;
      paymentMethod: string;
      phoneNumber: string;
      status: string;
      statusMessage?: string;
      consumedByMedia?: boolean;
      mediaProcessingFailed?: boolean;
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
      library: 'Library',
      profile: 'Profile',
    }
  );
  const [brandingSaving, setBrandingSaving] = useState(false);

  // Homepage Manager state
  const [sections, setSections] = useState<HomepageSectionConfig[]>(
    adminSettings.homepageSections?.length ? adminSettings.homepageSections : DEFAULT_HOMEPAGE_SECTIONS
  );
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerBadge, setBannerBadge] = useState('Featured');
  const [bannerTarget, setBannerTarget] = useState<'home' | 'music' | 'videos' | 'podcasts' | 'feed'>('music');
  const [bannerFile, setBannerFile] = useState<File | null>(null);

  // Jingle Center state
  const [jingleEnabled, setJingleEnabled] = useState(jingleSettings.enabled);
  const [jingleUrl, setJingleUrl] = useState(jingleSettings.jingleUrl || '');
  const [jingleName, setJingleName] = useState(jingleSettings.jingleName || '');
  const [jinglePosition, setJinglePosition] = useState<'beginning' | 'end'>(jingleSettings.position || 'beginning');
  const [jingleOffsetSec, setJingleOffsetSec] = useState(String(jingleSettings.offsetSec ?? 0));
  const [jingleVolume, setJingleVolume] = useState(String(jingleSettings.volume ?? 0.72));
  const [jingleBusy, setJingleBusy] = useState(false);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);

  // Pricing state
  const [songFee, setSongFee] = useState(String(adminSettings.songPublishFeeZmw));
  const [annualFee, setAnnualFee] = useState(String(adminSettings.annualPlanFeeZmw));
  const [commission, setCommission] = useState(String(adminSettings.platformCommissionPct));
  const [popunderUrl, setPopunderUrl] = useState(adminSettings.adsterraPopunderUrl || '');

  // Content Sub-tab
  const [contentSub, setContentSub] = useState<'tracks' | 'albums' | 'playlists' | 'videos'>('tracks');

  useEffect(() => {
    setAppName(adminSettings.appName || 'Zedvevo');
    setAppDescription(adminSettings.appDescription || 'Music · Videos · Podcasts · Creators');
    setAnnouncementText(adminSettings.announcementText || '');
    setPrimaryColor(adminSettings.primaryColor || '#071B3A');
    setSecondaryColor(adminSettings.secondaryColor || '#102D52');
    setAccentColor(adminSettings.accentColor || '#236BCE');
    setLogoUrl(adminSettings.logoUrl || '');
    setFaviconUrl(adminSettings.faviconUrl || '');
    setHeroBannerUrl(adminSettings.heroBannerUrl || '');
    setBackgroundImageUrl(adminSettings.backgroundImageUrl || '');
    if (adminSettings.navLabels) setNavLabels(adminSettings.navLabels);
    if (adminSettings.homepageSections?.length) setSections(adminSettings.homepageSections);
    setSongFee(String(adminSettings.songPublishFeeZmw));
    setAnnualFee(String(adminSettings.annualPlanFeeZmw));
    setCommission(String(adminSettings.platformCommissionPct));
    setPopunderUrl(adminSettings.adsterraPopunderUrl || '');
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
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to fetch Lipila ledger.');
    } finally {
      setLedgerLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'finance' && isAdmin) {
      void loadLipilaLedger();
    }
  }, [tab, isAdmin]);

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-3">
        <Shield className="w-10 h-10 text-[#236BCE] mx-auto" />
        <h2 className="font-display text-xl font-extrabold text-[#071B3A]">Administrator Access Restricted</h2>
        <p className="text-xs text-[#5A6B82]">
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
    try {
      const res = await adminConnectOfficialYouTube();
      setStatusMessage(
        res.channelVerified
          ? `Connected and verified official @ZedvevoVideos channel (${res.channelTitle || 'Zedvevo Videos'}).`
          : 'Official YouTube account connected.'
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to verify official @ZedvevoVideos YouTube OAuth.');
    } finally {
      setYtConnecting(false);
    }
  };

  const handleSyncOfficialYT = async () => {
    setYtSyncing(true);
    try {
      const vids = await fetchOfficialChannelVideos();
      setStatusMessage(`Synced ${vids.length} videos from Official Zedvevo Videos.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Channel video sync failed.');
    } finally {
      setYtSyncing(false);
    }
  };

  const handleRetryJob = async (job: typeof youtubeUploadJobs[number]) => {
    setRetryingJobId(job.id);
    try {
      await adminRetryYouTubeJob(job);
      setStatusMessage(`Successfully retried and published "${job.title}" to Zedvevo Videos.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Retry failed.');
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
        setStatusMessage('Please select podcast cover artwork from your device.');
        setPodSubmitting(false);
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
        setStatusMessage(`Updated podcast show "${podTitle.trim()}".`);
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
        setStatusMessage(`Published podcast show "${podTitle.trim()}".`);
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
      setStatusMessage(err instanceof Error ? err.message : 'Failed to save podcast show.');
    } finally {
      setPodSubmitting(false);
    }
  };

  const handleCreateEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetShowId = epPodcastId || allPodcastsAdmin[0]?.id;
    if (!targetShowId || !epTitle.trim() || !epAudioFile) {
      setStatusMessage('Select a podcast show, episode title, and an MP3/audio file from your device.');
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
      setEpTitle('');
      setEpDesc('');
      setEpNumber('');
      setEpScheduledAt('');
      setEpAudioFile(null);
      setEpCoverFile(null);
      setStatusMessage(`Episode "${epTitle.trim()}" uploaded and published.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to create episode.');
    } finally {
      setEpSubmitting(false);
    }
  };

  const handlePublishTop5 = async () => {
    setSavingTop5(true);
    try {
      await adminSaveWeeklyTop5(top5Draft);
      setStatusMessage(`Published Top 5 Songs of the Week (${weeklyPeriodInfo.weekStart} – ${weeklyPeriodInfo.weekEnd}).`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to publish Top 5 chart.');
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
    if ((adMediaType === 'html' || adMediaType === 'script') && !adCode.trim()) {
      setStatusMessage('Please paste your HTML or Adsterra/Google AdSense script code before saving.');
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
          adCode: adMediaType === 'html' || adMediaType === 'script' ? adCode.trim() : undefined,
          imageUrl: imageUrl ?? (adMediaType === 'image' ? existing?.imageUrl : undefined),
          videoUrl: videoUrl ?? (adMediaType === 'video' ? existing?.videoUrl : undefined),
          targetUrl: adTargetUrl.trim() || undefined,
          placement: adPlacement,
          targetSections: targetSectionsList,
          priority: Number(adPriority) || 0,
          deviceTargeting: adDeviceTargeting,
          startDate: adStartDate || undefined,
          endDate: adEndDate || undefined,
          frequencyHours: Number(adFreqHours) || 0,
          maxImpressionsPerSession: Number(adMaxSession) || 5,
        });
        setStatusMessage('Advertisement campaign updated.');
      } else {
        await adminCreateAdvertisement({
          title: adTitle.trim(),
          description: adDescription.trim() || undefined,
          provider: adProvider,
          mediaType: adMediaType,
          adFormat,
          adCode: adMediaType === 'html' || adMediaType === 'script' ? adCode.trim() : undefined,
          imageUrl,
          videoUrl,
          targetUrl: adTargetUrl.trim() || undefined,
          placement: adPlacement,
          targetSections: targetSectionsList,
          priority: Number(adPriority) || 0,
          deviceTargeting: adDeviceTargeting,
          startDate: adStartDate || undefined,
          endDate: adEndDate || undefined,
          frequencyHours: Number(adFreqHours) || 0,
          maxImpressionsPerSession: Number(adMaxSession) || 5,
        });
        setStatusMessage('Advertisement campaign launched.');
      }
      resetAdForm();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to save advertisement.');
    } finally {
      setAdSubmitting(false);
    }
  };

  const handleAssetUpload = async (file: File, setter: (url: string) => void, label: string) => {
    try {
      const uploaded = await uploadDeviceFile(file);
      setter(uploaded.url);
      setStatusMessage(`${label} uploaded. Click "Save Branding & Appearance" to apply.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : `Failed to upload ${label}.`);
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
        logoUrl,
        faviconUrl,
        heroBannerUrl,
        backgroundImageUrl,
        navLabels,
      });
      setStatusMessage('Branding, theme colors, and navigation labels saved globally.');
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
        offsetSec: Number(jingleOffsetSec) || 0,
        volume: Number(jingleVolume) || 0.72,
      });
      setStatusMessage(`Official Zedvevo jingle "${file.name}" uploaded and activated.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to upload jingle file.');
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
        offsetSec: Number(jingleOffsetSec) || 0,
        volume: Number(jingleVolume) || 0.72,
      });
      setStatusMessage('Generated and activated the Official Zedvevo Audio Jingle!');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to generate default jingle.');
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
        offsetSec: Number(jingleOffsetSec) || 0,
        volume: Number(jingleVolume) || 0.72,
      });
      setStatusMessage(`"${track.title}": ${res.message}`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Jingle reprocessing failed.');
    } finally {
      setReprocessingId(null);
    }
  };

  const handleCreateBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerFile || !bannerTitle.trim()) {
      setStatusMessage('Please select a banner image from your device and enter a title.');
      return;
    }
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
      setStatusMessage('Hero banner published.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to publish banner.');
    }
  };

  const navTabs = [
    { id: 'overview', label: 'Overview', icon: Shield },
    { id: 'youtube_central', label: 'Official YouTube', icon: Video },
    { id: 'podcasts', label: 'Podcasts', icon: Podcast },
    { id: 'top5', label: 'Weekly Top 5', icon: TrendingUp },
    { id: 'ads', label: 'Ads & Analytics', icon: Megaphone },
    { id: 'branding', label: 'Branding & Theme', icon: Palette },
    { id: 'homepage', label: 'Homepage & Banners', icon: Layout },
    { id: 'jingle', label: 'Jingle & Audio Mixer', icon: Volume2 },
    { id: 'content', label: 'Music, Albums & Videos', icon: Music },
    { id: 'users', label: 'Users & Creators', icon: Users },
    { id: 'finance', label: 'Payments & Lipila', icon: DollarSign },
    { id: 'logs', label: 'Audit Logs', icon: History },
  ] as const;

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#0A2245] rounded-3xl p-6 md:p-8 text-white shadow-xl">
        <p className="text-xs font-bold text-[#93C5FD] flex items-center gap-1.5">
          <Shield className="w-4 h-4" /> Zedvevo Master Control Panel
        </p>
        <h2 className="font-display text-2xl md:text-3xl font-extrabold mt-1">
          Platform Administration, Central Video Publishing, Podcasts & Advertising
        </h2>
        {statusMessage && (
          <div className="mt-3 bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-xs text-blue-100 font-semibold flex items-center justify-between gap-2">
            <span>{statusMessage}</span>
            <button type="button" onClick={() => setStatusMessage('')} className="text-[#93C5FD] font-bold">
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
              className={`px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                tab === item.id
                  ? 'bg-[#071B3A] text-white shadow-sm'
                  : 'bg-white text-[#5A6B82] hover:text-[#071B3A] border border-[#DCE6F2]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="ios-card p-5">
            <span className="text-xs text-[#5A6B82] font-semibold">Registered Profiles</span>
            <h3 className="text-3xl font-extrabold text-[#071B3A] mt-1 tabular-nums">{profiles.length}</h3>
          </div>
          <div className="ios-card p-5">
            <span className="text-xs text-[#5A6B82] font-semibold">Songs (Branded / Pending)</span>
            <h3 className="text-3xl font-extrabold text-[#236BCE] mt-1 tabular-nums">
              {masterTracks.length}{' '}
              <span className="text-xs font-bold text-[#5A6B82]">
                ({brandedCount}/{pendingJingleCount})
              </span>
            </h3>
          </div>
          <div className="ios-card p-5">
            <span className="text-xs text-[#5A6B82] font-semibold">Podcasts & Episodes</span>
            <h3 className="text-3xl font-extrabold text-[#071B3A] mt-1 tabular-nums">
              {allPodcastsAdmin.length} · {allEpisodesAdmin.length}
            </h3>
          </div>
          <div className="ios-card p-5">
            <span className="text-xs text-[#5A6B82] font-semibold">Videos & Feed Posts</span>
            <h3 className="text-3xl font-extrabold text-[#102D52] mt-1 tabular-nums">
              {videos.length} · {feedPosts.length}
            </h3>
          </div>
        </div>
      )}

      {/* CENTRALIZED OFFICIAL YOUTUBE (@ZedvevoVideos) MANAGEMENT */}
      {tab === 'youtube_central' && (
        <div className="space-y-6">
          <div className="ios-card p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              {officialYouTubeStatus?.avatarUrl ? (
                <img
                  src={officialYouTubeStatus.avatarUrl}
                  alt={officialYouTubeStatus.channelTitle || 'Zedvevo Videos'}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover border border-[#DCE6F2]"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-[#EDF3FC] text-[#236BCE] flex items-center justify-center">
                  <Video className="w-7 h-7" />
                </div>
              )}
              <div>
                <p className="text-xs font-bold text-[#236BCE]">
                  Official Channel: {officialYouTubeStatus?.channelHandle || '@ZedvevoVideos'}
                </p>
                <h3 className="font-display text-xl font-extrabold text-[#071B3A]">
                  {officialYouTubeStatus?.channelTitle || 'Zedvevo Videos'}
                </h3>
                <p className="text-xs text-[#5A6B82] mt-0.5">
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
                className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-5 py-2.5 rounded-xl text-xs"
              >
                {ytConnecting
                  ? 'Verifying OAuth...'
                  : officialYouTubeStatus?.connected
                    ? 'Reconnect & Verify @ZedvevoVideos'
                    : 'Connect Official @ZedvevoVideos'}
              </button>
              <button
                type="button"
                disabled={ytSyncing}
                onClick={handleSyncOfficialYT}
                className="bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] font-bold px-4 py-2.5 rounded-xl text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${ytSyncing ? 'animate-spin' : ''}`} />
                {ytSyncing ? 'Syncing...' : 'Sync Videos'}
              </button>
              {officialYouTubeStatus?.connected && (
                <button
                  type="button"
                  onClick={() => adminDisconnectOfficialYouTube().then(() => setStatusMessage('Official YouTube disconnected.'))}
                  className="bg-[#F5F7FA] text-[#5A6B82] hover:text-[#071B3A] font-bold px-4 py-2.5 rounded-xl text-xs border border-[#DCE6F2]"
                >
                  Disconnect
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-3">
              <h4 className="font-display font-extrabold text-base text-[#071B3A]">
                Central Video Upload Queue & Retries ({youtubeUploadJobs.length})
              </h4>
              {youtubeUploadJobs.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">No central video uploads recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#DCE6F2] max-h-96 overflow-y-auto">
                  {youtubeUploadJobs.map((job) => (
                    <div key={job.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-[#071B3A] truncate">
                          {job.title} <span className="font-normal text-[#5A6B82]">by {job.artistName}</span>
                        </p>
                        <p className="text-[11px] text-[#5A6B82] truncate">
                          {job.status === 'failed'
                            ? job.errorMessage || 'Upload failed'
                            : job.youtubeId
                              ? `Published ID: ${job.youtubeId}`
                              : `Progress: ${job.progress}%`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                            job.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : job.status === 'failed'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-[#EDF3FC] text-[#236BCE]'
                          }`}
                        >
                          {job.status}
                        </span>
                        {job.status === 'failed' && job.retryFileUrl && (
                          <button
                            type="button"
                            disabled={retryingJobId === job.id}
                            onClick={() => handleRetryJob(job)}
                            className="px-3 py-1 rounded-lg bg-[#071B3A] text-white font-bold text-[11px] inline-flex items-center gap-1"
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
              <h4 className="font-display font-extrabold text-base text-[#071B3A]">
                Publishing History Log ({youtubeUploadHistory.length})
              </h4>
              {youtubeUploadHistory.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">No central publishing history entries yet.</p>
              ) : (
                <div className="divide-y divide-[#DCE6F2] max-h-96 overflow-y-auto">
                  {youtubeUploadHistory.map((h) => (
                    <div key={h.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-[#071B3A] truncate">{h.title}</p>
                        <p className="text-[11px] text-[#5A6B82] truncate">
                          {h.artistName} · {h.channelHandle || '@ZedvevoVideos'}{' '}
                          {h.youtubeId ? `· ${h.youtubeId}` : ''}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${
                          h.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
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
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Create / Edit Podcast Show */}
            <form onSubmit={handleSavePodcastShow} className="ios-card p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
                  <Podcast className="w-4 h-4 text-[#236BCE]" />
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
                    className="text-xs font-bold text-[#236BCE]"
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
                  className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                />
                <input
                  type="text"
                  required
                  value={podHostName}
                  onChange={(e) => setPodHostName(e.target.value)}
                  placeholder="Host Name"
                  className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={podCategory}
                  onChange={(e) => setPodCategory(e.target.value)}
                  className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                >
                  <option value="Music Talk">Music Talk</option>
                  <option value="Interviews">Interviews</option>
                  <option value="Culture">Culture</option>
                  <option value="Industry">Industry</option>
                  <option value="Comedy">Comedy</option>
                  <option value="Lifestyle">Lifestyle</option>
                  <option value="Faith & Motivation">Faith & Motivation</option>
                </select>
                <input
                  type="datetime-local"
                  value={podScheduledAt}
                  onChange={(e) => setPodScheduledAt(e.target.value)}
                  className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                  title="Optional release schedule"
                />
              </div>

              <textarea
                value={podDesc}
                onChange={(e) => setPodDesc(e.target.value)}
                placeholder="Show description..."
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm h-16 resize-none text-[#142238]"
              />
              <input
                type="text"
                value={podHostBio}
                onChange={(e) => setPodHostBio(e.target.value)}
                placeholder="Host bio (optional)"
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
              />

              <div className="grid grid-cols-2 gap-3">
                <label className="block bg-[#F5F7FA] border border-dashed border-[#DCE6F2] rounded-xl p-2.5 text-center text-xs font-bold cursor-pointer truncate">
                  {podCoverFile ? podCoverFile.name : 'Show Artwork (Device)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPodCoverFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
                <label className="block bg-[#F5F7FA] border border-dashed border-[#DCE6F2] rounded-xl p-2.5 text-center text-xs font-bold cursor-pointer truncate">
                  {podHostAvatarFile ? podHostAvatarFile.name : 'Host Avatar (Optional)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPodHostAvatarFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-4 text-xs font-semibold text-[#071B3A]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={podPublished} onChange={(e) => setPodPublished(e.target.checked)} className="accent-[#236BCE]" />
                  Published
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={podFeatured} onChange={(e) => setPodFeatured(e.target.checked)} className="accent-[#236BCE]" />
                  Featured
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={podExclusive} onChange={(e) => setPodExclusive(e.target.checked)} className="accent-[#236BCE]" />
                  Zedvevo Exclusive
                </label>
              </div>

              <button
                type="submit"
                disabled={podSubmitting}
                className="w-full bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-2.5 rounded-xl text-xs"
              >
                {podSubmitting ? 'Saving Show...' : editingPodcast ? 'Save Show Changes' : 'Create Podcast Show'}
              </button>
            </form>

            {/* Upload Podcast Episode + Announcement */}
            <div className="space-y-6">
              <form onSubmit={handleCreateEpisode} className="ios-card p-6 space-y-3">
                <h3 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[#236BCE]" /> Upload Podcast Episode
                </h3>

                <select
                  value={epPodcastId || allPodcastsAdmin[0]?.id || ''}
                  onChange={(e) => setEpPodcastId(e.target.value)}
                  className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                  required
                >
                  {allPodcastsAdmin.length === 0 ? (
                    <option value="">Create a Podcast Show first</option>
                  ) : (
                    allPodcastsAdmin.map((show) => (
                      <option key={show.id} value={show.id}>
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
                    className="sm:col-span-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={epNumber}
                    onChange={(e) => setEpNumber(e.target.value)}
                    placeholder="Ep #"
                    className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                  />
                </div>

                <textarea
                  value={epDesc}
                  onChange={(e) => setEpDesc(e.target.value)}
                  placeholder="Episode summary or show notes..."
                  className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm h-16 resize-none text-[#142238]"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block bg-[#F5F7FA] border border-dashed border-[#DCE6F2] rounded-xl p-2.5 text-center text-xs font-bold cursor-pointer truncate">
                    {epAudioFile ? epAudioFile.name : 'Audio File (MP3/WAV/M4A)'}
                    <input
                      type="file"
                      accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,.mp3,.wav,.m4a"
                      onChange={(e) => setEpAudioFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                  <label className="block bg-[#F5F7FA] border border-dashed border-[#DCE6F2] rounded-xl p-2.5 text-center text-xs font-bold cursor-pointer truncate">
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
                    className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                  />
                  <div className="flex flex-wrap gap-3 text-xs font-semibold text-[#071B3A]">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={epPublished} onChange={(e) => setEpPublished(e.target.checked)} className="accent-[#236BCE]" />
                      Live
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={epFeatured} onChange={(e) => setEpFeatured(e.target.checked)} className="accent-[#236BCE]" />
                      Featured
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={epExclusive} onChange={(e) => setEpExclusive(e.target.checked)} className="accent-[#236BCE]" />
                      Exclusive
                    </label>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={epSubmitting || allPodcastsAdmin.length === 0}
                  className="w-full bg-[#236BCE] hover:bg-[#1D5BB3] disabled:opacity-60 text-white font-bold py-2.5 rounded-xl text-xs"
                >
                  {epSubmitting ? 'Uploading Episode...' : 'Publish Podcast Episode'}
                </button>
              </form>

              <div className="ios-card p-5 space-y-2.5">
                <h4 className="font-bold text-sm text-[#071B3A]">Publish Podcast Announcement</h4>
                <input
                  type="text"
                  value={podAnnouncementShow}
                  onChange={(e) => setPodAnnouncementShow(e.target.value)}
                  placeholder="Podcast Title (Optional)"
                  className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={podAnnouncementText}
                    onChange={(e) => setPodAnnouncementText(e.target.value)}
                    placeholder="e.g. New Podcast Episode Drops Tonight at 8PM!"
                    className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!podAnnouncementText.trim()) return;
                      adminPublishPodcastAnnouncement(podAnnouncementText.trim(), podAnnouncementShow.trim() || undefined).then(() => {
                        setPodAnnouncementText('');
                        setPodAnnouncementShow('');
                        setStatusMessage('Podcast announcement published to header bar & feed.');
                      });
                    }}
                    className="bg-[#071B3A] text-white font-bold px-4 py-2 rounded-xl text-xs shrink-0"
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
              <h4 className="font-bold text-sm text-[#071B3A]">Podcast Shows ({allPodcastsAdmin.length})</h4>
              <div className="divide-y divide-[#DCE6F2] max-h-96 overflow-y-auto">
                {allPodcastsAdmin.map((show) => (
                  <div key={show.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img src={show.coverUrl} alt={show.title} className="w-11 h-11 rounded-xl object-cover shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#071B3A] truncate">{show.title}</p>
                        <p className="text-[11px] text-[#5A6B82] truncate">
                          {show.hostName} · {show.category} · {show.episodesCount} episodes
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => adminUpdatePodcast(show.id, { featured: !show.featured })}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                          show.featured ? 'bg-[#236BCE] text-white' : 'bg-[#F5F7FA] text-[#5A6B82]'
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
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-[#EDF3FC] text-[#071B3A]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => adminDeletePodcast(show.id)}
                        className="p-1.5 text-[#5A6B82] hover:text-[#071B3A]"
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
              <h4 className="font-bold text-sm text-[#071B3A]">Podcast Episodes ({allEpisodesAdmin.length})</h4>
              <div className="divide-y divide-[#DCE6F2] max-h-96 overflow-y-auto">
                {allEpisodesAdmin.map((ep) => (
                  <div key={ep.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#071B3A] truncate">
                        Ep. {ep.episodeNumber}: {ep.title}
                      </p>
                      <p className="text-[11px] text-[#5A6B82] truncate">
                        {ep.podcastTitle} · {ep.duration} · {ep.plays} plays
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => adminUpdatePodcastEpisode(ep.id, { isPublished: !ep.isPublished })}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                          ep.isPublished ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {ep.isPublished ? 'Live' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={() => adminUpdatePodcastEpisode(ep.id, { featured: !ep.featured })}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                          ep.featured ? 'bg-[#236BCE] text-white' : 'bg-[#F5F7FA] text-[#5A6B82]'
                        }`}
                      >
                        Featured
                      </button>
                      <button
                        type="button"
                        onClick={() => adminDeletePodcastEpisode(ep.id)}
                        className="p-1.5 text-[#5A6B82] hover:text-[#071B3A]"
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
                <h3 className="font-display font-extrabold text-base text-[#071B3A]">
                  Top 5 Songs of the Week ({weeklyPeriodInfo.weekStart} – {weeklyPeriodInfo.weekEnd})
                </h3>
                <p className="text-xs text-[#5A6B82]">
                  Computed from real weekly streams, unique listeners, and likes. Customize or override positions #1–#5 below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTop5Draft(computedWeeklyRankings.slice(0, 5));
                  setStatusMessage('Reset Top 5 draft to live automated metrics. Click "Publish Top 5 Chart" to save.');
                }}
                className="px-3 py-1.5 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold"
              >
                Auto-Fill Live Metrics
              </button>
            </div>

            {top5Draft.length === 0 ? (
              <p className="text-xs text-[#5A6B82]">No published tracks available yet for the weekly chart.</p>
            ) : (
              <div className="space-y-3">
                {top5Draft.map((entry, idx) => (
                  <div key={`${entry.rank}-${idx}`} className="p-3 rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#071B3A] text-white text-xs font-extrabold">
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
                        className="flex-1 bg-white border border-[#DCE6F2] rounded-xl px-3 py-1.5 text-xs font-bold text-[#071B3A]"
                      >
                        {masterTracks.map((t) => (
                          <option key={t.id} value={t.id}>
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
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          entry.featured ? 'bg-[#236BCE] text-white' : 'bg-white text-[#5A6B82] border border-[#DCE6F2]'
                        }`}
                      >
                        {entry.featured ? 'Featured' : 'Feature'}
                      </button>
                    </div>
                    <p className="text-[11px] text-[#5A6B82] tabular-nums">
                      Weekly streams: {entry.weeklyStreams} · Unique listeners: {entry.uniqueListeners} · Likes: {entry.weeklyLikes} · Score: {Math.round(entry.score)}
                    </p>
                  </div>
                ))}

                <button
                  type="button"
                  disabled={savingTop5}
                  onClick={handlePublishTop5}
                  className="w-full bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-bold py-3 rounded-xl text-xs"
                >
                  {savingTop5 ? 'Publishing Top 5...' : 'Publish Top 5 Songs of the Week'}
                </button>
              </div>
            )}
          </div>

          <div className="ios-card p-6 space-y-3">
            <h4 className="font-display font-extrabold text-base text-[#071B3A]">
              Live Automated Weekly Contenders
            </h4>
            <div className="divide-y divide-[#DCE6F2]">
              {computedWeeklyRankings.slice(0, 10).map((item, i) => (
                <div key={item.trackId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-center font-extrabold text-[#236BCE] tabular-nums">#{i + 1}</span>
                    <img src={item.coverUrl} alt={item.title} className="w-9 h-9 rounded-lg object-cover shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold text-[#071B3A] truncate">{item.title}</p>
                      <p className="text-[11px] text-[#5A6B82] truncate">{item.artistName}</p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0 text-[11px] text-[#5A6B82]">
                    <p className="font-bold text-[#071B3A]">{item.weeklyStreams} wk plays</p>
                    <p>{item.uniqueListeners} listeners · {item.weeklyLikes} likes</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ADVERTISING & ANALYTICS DASHBOARD */}
      {tab === 'ads' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Total Impressions</span>
              <h4 className="text-2xl font-extrabold text-[#071B3A] mt-1 tabular-nums">
                {totalAdImpressions.toLocaleString()}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Total Clicks</span>
              <h4 className="text-2xl font-extrabold text-[#236BCE] mt-1 tabular-nums">
                {totalAdClicks.toLocaleString()}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Average CTR</span>
              <h4 className="text-2xl font-extrabold text-[#071B3A] mt-1 tabular-nums">{overallCtr}%</h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Active Campaigns</span>
              <h4 className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                {advertisements.filter((a) => a.active).length} / {advertisements.length}
              </h4>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveAd} className="ios-card p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-[#236BCE]" />
                  {editingAdId ? 'Edit Advertisement Campaign' : 'Create Ad / Code Placement'}
                </h3>
                {editingAdId && (
                  <button
                    type="button"
                    onClick={resetAdForm}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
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
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                required
              />
              <input
                type="text"
                value={adDescription}
                onChange={(e) => setAdDescription(e.target.value)}
                placeholder="Promotional copy / tagline (optional)"
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Provider</label>
                  <select
                    value={adProvider}
                    onChange={(e) => setAdProvider(e.target.value as 'Direct' | 'Adsterra' | 'Google AdSense')}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-semibold text-[#142238]"
                  >
                    <option value="Direct">Direct Sponsor</option>
                    <option value="Adsterra">Adsterra</option>
                    <option value="Google AdSense">Google AdSense</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Creative Type</label>
                  <select
                    value={adMediaType}
                    onChange={(e) => setAdMediaType(e.target.value as 'image' | 'video' | 'html' | 'script')}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-semibold text-[#142238]"
                  >
                    <option value="image">Image Banner</option>
                    <option value="video">Promo Video</option>
                    <option value="html">Custom HTML Ad</option>
                    <option value="script">Ad Network Script</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Ad Format</label>
                  <select
                    value={adFormat}
                    onChange={(e) => setAdFormat(e.target.value as AdvertisementFormat)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-semibold text-[#142238]"
                  >
                    <option value="banner">Banner Ad</option>
                    <option value="display">Display Ad</option>
                    <option value="responsive">Responsive Ad</option>
                    <option value="native">Native Ad</option>
                    <option value="video">Video Ad</option>
                    <option value="interstitial">Interstitial Ad</option>
                    <option value="promotional_banner">Promotional Banner</option>
                    <option value="sponsored_content">Sponsored Content</option>
                    <option value="custom_html">Custom HTML</option>
                    <option value="ad_network_script">Ad Network Script</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-1">
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Placement Zone</label>
                  <select
                    value={adPlacement}
                    onChange={(e) => setAdPlacement(e.target.value as AdvertisementPlacement)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-semibold text-[#142238]"
                  >
                    <option value="home_above">Home: Above Content</option>
                    <option value="homepage_hero">Home: Hero Banner</option>
                    <option value="home_below_featured">Home: Below Featured Artists</option>
                    <option value="home_between_sections">Home: Between Sections</option>
                    <option value="home_between_collections">Home: Between Collections</option>
                    <option value="music">Music: Top Banner</option>
                    <option value="music_between_albums">Music: Between Albums</option>
                    <option value="music_discovery">Music: Discovery</option>
                    <option value="videos">Videos: Top Banner</option>
                    <option value="videos_between_collections">Videos: Between Sections</option>
                    <option value="videos_discovery">Videos: Discovery</option>
                    <option value="podcasts">Podcasts: Page</option>
                    <option value="podcasts_between_collections">Podcasts: Between Shows</option>
                    <option value="artists_discovery">Artists: Directory</option>
                    <option value="artist_profile">Artists: Profile</option>
                    <option value="search">Search: Top</option>
                    <option value="search_between_groups">Search: Between Results</option>
                    <option value="library">Library Page</option>
                    <option value="between_collections">Feed / Between Collections</option>
                    <option value="promotional_banner">Global Bottom Banner</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Priority Weight</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={adPriority}
                    onChange={(e) => setAdPriority(e.target.value)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Device Targeting</label>
                  <select
                    value={adDeviceTargeting}
                    onChange={(e) => setAdDeviceTargeting(e.target.value as DeviceTargeting)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-semibold text-[#142238]"
                  >
                    <option value="all">All Devices</option>
                    <option value="mobile">Mobile Only</option>
                    <option value="desktop">Desktop Only</option>
                  </select>
                </div>
              </div>

              {(adMediaType === 'html' || adMediaType === 'script') ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#071B3A]">
                      Ad HTML / Network Script Code (Sandboxed)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAdPreview((p) => !p)}
                      className="text-[11px] font-bold text-[#236BCE] inline-flex items-center gap-1 hover:underline"
                    >
                      <Eye className="w-3.5 h-3.5" /> {showAdPreview ? 'Hide Preview' : 'Live Preview'}
                    </button>
                  </div>
                  <textarea
                    value={adCode}
                    onChange={(e) => setAdCode(e.target.value)}
                    rows={5}
                    placeholder="Paste Adsterra, Google AdSense, or custom HTML banner code..."
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
                  />
                  {showAdPreview && adCode.trim() && (
                    <div className="border border-[#236BCE]/30 rounded-2xl overflow-hidden bg-white">
                      <div className="px-3 py-1.5 bg-[#EDF3FC] text-[10px] font-bold text-[#071B3A]">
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
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                  />
                  <label className="block bg-[#F5F7FA] border border-dashed border-[#DCE6F2] rounded-xl p-3 text-center text-xs font-bold cursor-pointer">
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
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Start Date</label>
                  <input
                    type="date"
                    value={adStartDate}
                    onChange={(e) => setAdStartDate(e.target.value)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-2 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">End Date</label>
                  <input
                    type="date"
                    value={adEndDate}
                    onChange={(e) => setAdEndDate(e.target.value)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-2 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Freq (hrs)</label>
                  <input
                    type="number"
                    min={0}
                    value={adFreqHours}
                    onChange={(e) => setAdFreqHours(e.target.value)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-2 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[#5A6B82] block mb-0.5">Max / Session</label>
                  <input
                    type="number"
                    min={1}
                    value={adMaxSession}
                    onChange={(e) => setAdMaxSession(e.target.value)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-2 py-1.5 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={adSubmitting}
                className="w-full bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-2.5 rounded-xl text-xs"
              >
                {adSubmitting
                  ? 'Saving Advertisement...'
                  : editingAdId
                    ? 'Save Campaign Updates'
                    : 'Launch Advertisement Campaign'}
              </button>
            </form>

            <div className="ios-card p-6 space-y-4">
              <h3 className="font-display font-extrabold text-base text-[#071B3A]">
                All Campaigns ({advertisements.length})
              </h3>
              <div className="divide-y divide-[#DCE6F2] max-h-[460px] overflow-y-auto">
                {advertisements.map((ad) => {
                  const ctr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(1) : '0.0';
                  return (
                    <div key={ad.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#071B3A] truncate">
                          {ad.title} ·{' '}
                          <span className="uppercase text-[10px] text-[#236BCE]">
                            {ad.adFormat || ad.mediaType}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#5A6B82] tabular-nums">
                          {ad.provider} · {ad.placement} · P{ad.priority ?? 0} · {ad.deviceTargeting || 'all'} ·{' '}
                          {ad.impressions} impr · {ad.clicks} clicks ({ctr}% CTR)
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditAd(ad)}
                          className="p-1.5 text-[#5A6B82] hover:text-[#236BCE]"
                          title="Edit Ad"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => adminToggleAdvertisement(ad.id, !ad.active)}
                          className={`px-3 py-1 rounded-xl text-xs font-bold ${
                            ad.active ? 'bg-emerald-50 text-emerald-700' : 'bg-[#F5F7FA] text-[#5A6B82]'
                          }`}
                        >
                          {ad.active ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() => adminDeleteAdvertisement(ad.id)}
                          className="p-1.5 text-[#5A6B82] hover:text-[#071B3A]"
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
                <div className="pt-3 border-t border-[#DCE6F2]">
                  <p className="text-[11px] font-bold text-[#5A6B82] mb-1.5">Recent Telemetry Events</p>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {adAnalyticsEvents.slice(0, 10).map((ev) => (
                      <div key={ev.id} className="flex justify-between text-[11px] text-[#142238]">
                        <span className="truncate">{ev.adTitle || ev.adId}</span>
                        <span className="font-bold capitalize text-[#236BCE] shrink-0">
                          {ev.eventType} ({ev.placement})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BRANDING & APPEARANCE */}
      {tab === 'branding' && (
        <form onSubmit={handleSaveBranding} className="ios-card p-6 md:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Palette className="w-5 h-5 text-[#236BCE]" /> Brand Identity, Logos & Dynamic Theme
              </h3>
              <p className="text-xs text-[#5A6B82]">
                Upload custom platform logo, favicon, hero banner, background image, and adjust iOS Navy brand colors live.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPrimaryColor('#071B3A');
                setSecondaryColor('#102D52');
                setAccentColor('#236BCE');
              }}
              className="text-xs font-bold text-[#236BCE] hover:underline"
            >
              Reset iOS Navy Colors
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#071B3A] mb-1">App Name</label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#071B3A] mb-1">Tagline / Subtitle</label>
              <input
                type="text"
                value={appDescription}
                onChange={(e) => setAppDescription(e.target.value)}
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#071B3A] mb-1">Top Announcement Bar (Optional)</label>
              <input
                type="text"
                value={announcementText}
                onChange={(e) => setAnnouncementText(e.target.value)}
                placeholder="e.g. New Podcast Episode Live Now!"
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[#F5F7FA] rounded-2xl p-3 border border-[#DCE6F2] flex items-center justify-between">
              <span className="text-xs font-bold text-[#071B3A]">Primary Navy</span>
              <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer" />
            </div>
            <div className="bg-[#F5F7FA] rounded-2xl p-3 border border-[#DCE6F2] flex items-center justify-between">
              <span className="text-xs font-bold text-[#071B3A]">Secondary Navy</span>
              <input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer" />
            </div>
            <div className="bg-[#F5F7FA] rounded-2xl p-3 border border-[#DCE6F2] flex items-center justify-between">
              <span className="text-xs font-bold text-[#071B3A]">Royal Blue Accent</span>
              <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Header Logo', val: logoUrl, setter: setLogoUrl },
              { label: 'Favicon Icon', val: faviconUrl, setter: setFaviconUrl },
              { label: 'Default Hero Image', val: heroBannerUrl, setter: setHeroBannerUrl },
              { label: 'Background Overlay', val: backgroundImageUrl, setter: setBackgroundImageUrl },
            ].map((asset) => (
              <div key={asset.label} className="bg-[#F5F7FA] rounded-2xl p-4 border border-[#DCE6F2] space-y-2 text-center">
                <p className="text-xs font-bold text-[#071B3A]">{asset.label}</p>
                {asset.val && (
                  <img src={asset.val} alt={asset.label} className="w-14 h-14 mx-auto rounded-xl object-cover border border-[#DCE6F2]" />
                )}
                <label className="block bg-white border border-[#DCE6F2] hover:border-[#236BCE] rounded-xl py-2 px-3 text-[11px] font-bold text-[#071B3A] cursor-pointer">
                  Upload From Device
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/svg+xml"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleAssetUpload(f, asset.setter, asset.label);
                    }}
                    className="hidden"
                  />
                </label>
                {asset.val && (
                  <button type="button" onClick={() => asset.setter('')} className="text-[11px] font-semibold text-[#5A6B82] hover:text-[#071B3A]">
                    Clear
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-[#071B3A]">Navigation Labels</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-3">
              {(['home', 'music', 'videos', 'podcasts', 'artists', 'library', 'profile'] as const).map((key) => (
                <div key={key}>
                  <label className="text-[11px] text-[#5A6B82] capitalize block mb-1">{key}</label>
                  <input
                    type="text"
                    value={navLabels[key] || ''}
                    onChange={(e) => setNavLabels((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#142238]"
                  />
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={brandingSaving}
            className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-6 py-3 rounded-xl text-xs shadow-md"
          >
            {brandingSaving ? 'Saving Branding...' : 'Save Branding & Appearance'}
          </button>
        </form>
      )}

      {/* HOMEPAGE MANAGER & BANNERS */}
      {tab === 'homepage' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="ios-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#071B3A]">Homepage Section Order & Visibility</h3>
              <button
                type="button"
                onClick={() =>
                  adminSaveSettings({ homepageSections: sections }).then(() =>
                    setStatusMessage('Homepage section layout saved.')
                  )
                }
                className="bg-[#236BCE] text-white text-xs font-bold px-4 py-2 rounded-xl"
              >
                Save Layout
              </button>
            </div>
            <div className="space-y-2">
              {sections.map((sec, idx) => (
                <div key={sec.id} className="bg-[#F5F7FA] rounded-2xl p-3 border border-[#DCE6F2] flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={sec.enabled}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, enabled: e.target.checked } : s))
                      )
                    }
                    className="accent-[#236BCE]"
                  />
                  <input
                    type="text"
                    value={sec.title}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s))
                      )
                    }
                    className="flex-1 bg-white border border-[#DCE6F2] rounded-xl px-3 py-1.5 text-xs font-bold text-[#071B3A]"
                  />
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSection(idx, -1)}
                    className="p-1.5 rounded-lg bg-white border border-[#DCE6F2] disabled:opacity-40"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === sections.length - 1}
                    onClick={() => moveSection(idx, 1)}
                    className="p-1.5 rounded-lg bg-white border border-[#DCE6F2] disabled:opacity-40"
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
              <h3 className="font-bold text-base text-[#071B3A] flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#236BCE]" /> Add Hero Banner (Device Image)
              </h3>
              <input
                type="text"
                value={bannerTitle}
                onChange={(e) => setBannerTitle(e.target.value)}
                placeholder="Banner Headline"
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                required
              />
              <input
                type="text"
                value={bannerSubtitle}
                onChange={(e) => setBannerSubtitle(e.target.value)}
                placeholder="Subtitle"
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={bannerBadge}
                  onChange={(e) => setBannerBadge(e.target.value)}
                  placeholder="Badge Label"
                  className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                />
                <select
                  value={bannerTarget}
                  onChange={(e) => setBannerTarget(e.target.value as any)}
                  className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
                >
                  <option value="home">Home</option>
                  <option value="music">Music Tab</option>
                  <option value="videos">Videos Tab</option>
                  <option value="podcasts">Podcasts Tab</option>
                  <option value="feed">Feed Tab</option>
                </select>
              </div>
              <label className="block bg-[#F5F7FA] border border-dashed border-[#DCE6F2] rounded-xl p-3 text-center text-xs font-bold cursor-pointer">
                {bannerFile ? bannerFile.name : 'Select Banner Image From Device'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setBannerFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
              <button type="submit" className="w-full bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-2.5 rounded-xl text-xs">
                Publish Banner
              </button>
            </form>

            <div className="ios-card p-6 space-y-3">
              <h3 className="font-bold text-base text-[#071B3A]">Active Banners ({heroBanners.length})</h3>
              {heroBanners.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 py-2 border-b border-[#DCE6F2] last:border-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <img src={b.imageUrl} alt={b.title} className="w-16 h-10 rounded-lg object-cover" />
                    <p className="text-xs font-bold truncate text-[#071B3A]">{b.title}</p>
                  </div>
                  <button type="button" onClick={() => adminDeleteHeroBanner(b.id)} className="text-[#5A6B82] hover:text-[#071B3A] p-1.5">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MANDATORY ZEDVEVO AUDIO JINGLE & FFmpeg MIXING CENTER */}
      {tab === 'jingle' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-4">
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Sliders className="w-5 h-5 text-[#236BCE]" /> Official Zedvevo Jingle Configuration
              </h3>

              <label className="flex items-center gap-2.5 text-xs font-bold text-[#071B3A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={jingleEnabled}
                  onChange={(e) => setJingleEnabled(e.target.checked)}
                  className="accent-[#236BCE]"
                />
                Enable automatic FFmpeg audio jingle mixing on all new uploads
              </label>

              <div className="bg-[#F5F7FA] rounded-2xl p-4 border border-[#DCE6F2] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#071B3A]">Active Official Jingle File</p>
                    <p className="text-[11px] text-[#5A6B82] truncate">
                      {jingleUrl ? jingleName || jingleUrl : 'No jingle audio uploaded yet'}
                    </p>
                  </div>
                  {jingleUrl && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />}
                </div>

                {jingleUrl && <audio controls src={jingleUrl} className="w-full h-10" />}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-2.5 px-3 rounded-xl text-xs text-center cursor-pointer">
                    {jingleBusy ? 'Uploading...' : 'Upload Jingle (MP3/WAV)'}
                    <input
                      type="file"
                      accept="audio/mpeg,audio/wav,audio/mp4,.mp3,.wav,.m4a"
                      onChange={handleUploadJingleFile}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={jingleBusy}
                    onClick={handleGenerateStarterJingle}
                    className="bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-bold py-2.5 px-3 rounded-xl text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Generate Official Jingle
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#071B3A] mb-1">Placement</label>
                  <select
                    value={jinglePosition}
                    onChange={(e) => setJinglePosition(e.target.value as 'beginning' | 'end')}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="beginning">Beginning (Intro)</option>
                    <option value="end">End (Outro)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#071B3A] mb-1">Start Offset (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={jingleOffsetSec}
                    onChange={(e) => setJingleOffsetSec(e.target.value)}
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#071B3A] mb-1">
                    Jingle Volume ({Math.round(Number(jingleVolume) * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={jingleVolume}
                    onChange={(e) => setJingleVolume(e.target.value)}
                    className="w-full accent-[#236BCE] mt-2"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  adminSaveJingleSettings({
                    enabled: jingleEnabled,
                    jingleUrl,
                    jingleName,
                    position: jinglePosition,
                    offsetSec: Number(jingleOffsetSec) || 0,
                    volume: Number(jingleVolume) || 0.72,
                  }).then(() => setStatusMessage('Jingle configuration saved.'))
                }
                className="w-full bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-3 rounded-xl text-xs"
              >
                Save Jingle Settings
              </button>
            </div>

            <div className="ios-card p-6 space-y-3">
              <h3 className="font-display text-lg font-extrabold text-[#071B3A]">
                Tracks Jingle Status & Reprocessing ({masterTracks.length})
              </h3>
              <p className="text-xs text-[#5A6B82]">
                Reprocess any uploaded track from its clean original master to embed the latest Zedvevo jingle & ID3 tags.
              </p>
              <div className="divide-y divide-[#DCE6F2] max-h-96 overflow-y-auto pr-1">
                {masterTracks.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#071B3A] truncate">{t.title}</p>
                      <p className="text-[11px] text-[#5A6B82]">
                        {t.artistName} ·{' '}
                        <span className={t.jingleApplied ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                          {t.jingleApplied ? 'Branded MP3 Ready' : 'Pending Jingle'}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={reprocessingId === t.id || !jingleUrl}
                      onClick={() => handleReprocessTrack(t)}
                      className="px-3 py-1.5 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] disabled:opacity-50 text-[#071B3A] text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${reprocessingId === t.id ? 'animate-spin' : ''}`} />
                      {reprocessingId === t.id ? 'Mixing...' : 'Reprocess'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-[#071B3A]">FFmpeg Audio Processing Jobs ({audioProcessingJobs.length})</h4>
              <div className="divide-y divide-[#DCE6F2] max-h-64 overflow-y-auto">
                {audioProcessingJobs.map((job) => (
                  <div key={job.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#071B3A] truncate">{job.trackTitle} — {job.artistName}</p>
                      <p className="text-[11px] text-[#5A6B82] truncate">{job.message}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${job.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                      {job.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="ios-card p-6 space-y-3">
              <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-1.5">
                <Download className="w-4 h-4 text-[#236BCE]" /> Branded MP3 Download Records ({downloadRecords.length})
              </h4>
              <div className="divide-y divide-[#DCE6F2] max-h-64 overflow-y-auto">
                {downloadRecords.map((dl) => (
                  <div key={dl.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#071B3A] truncate">{dl.trackTitle}</p>
                      <p className="text-[11px] text-[#5A6B82] truncate">{dl.artistName}</p>
                    </div>
                    <span className="text-[11px] text-[#236BCE] font-semibold shrink-0">Verified Branded MP3</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MUSIC, ALBUMS, PLAYLISTS & VIDEOS MODERATION */}
      {tab === 'content' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'tracks', label: `Music (${masterTracks.length})` },
                { id: 'albums', label: `Albums (${albums.length})` },
                { id: 'playlists', label: `Playlists (${playlists.length})` },
                { id: 'videos', label: `Videos (${videos.length})` },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setContentSub(s.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold ${
                  contentSub === s.id ? 'bg-[#236BCE] text-white' : 'bg-white text-[#5A6B82] border border-[#DCE6F2]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {contentSub === 'tracks' && (
            <div className="ios-card p-6 space-y-2">
              {masterTracks.map((t) => (
                <div key={t.id} className="py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE6F2] last:border-0">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#071B3A] truncate">{t.title}</p>
                    <p className="text-xs text-[#5A6B82]">
                      {t.artistName} · {t.genre} · {t.plays} plays
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => adminSetTrackFlags(t.id, { isPublished: !t.isPublished })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${t.isPublished ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}
                    >
                      {t.isPublished ? 'Published' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      onClick={() => adminSetTrackFlags(t.id, { downloadPermitted: t.downloadPermitted === false })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${t.downloadPermitted !== false ? 'bg-[#EDF3FC] text-[#071B3A]' : 'bg-gray-100 text-[#5A6B82]'}`}
                    >
                      {t.downloadPermitted !== false ? 'Download On' : 'Download Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => adminSetTrackFlags(t.id, { featured: !t.featured })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${t.featured ? 'bg-[#236BCE] text-white' : 'bg-[#F5F7FA] text-[#5A6B82]'}`}
                    >
                      Featured
                    </button>
                    <button
                      type="button"
                      onClick={() => adminSetTrackFlags(t.id, { exclusive: !t.exclusive })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${t.exclusive ? 'bg-[#071B3A] text-white' : 'bg-[#F5F7FA] text-[#5A6B82]'}`}
                    >
                      Exclusive
                    </button>
                    <button
                      type="button"
                      onClick={() => adminDeleteContent('musicTracks', t.id)}
                      className="p-1.5 text-[#5A6B82] hover:text-[#071B3A]"
                      title="Delete Track"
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
                <div key={a.id} className="py-3 flex items-center justify-between gap-3 border-b border-[#DCE6F2] last:border-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <img src={a.coverUrl} alt={a.title} className="w-11 h-11 rounded-xl object-cover" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#071B3A] truncate">{a.title}</p>
                      <p className="text-xs text-[#5A6B82]">{a.artistName} · {a.trackIds.length} songs</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => adminSetAlbumFeatured(a.id, !a.featured)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold ${a.featured ? 'bg-[#236BCE] text-white' : 'bg-[#F5F7FA] text-[#071B3A]'}`}
                    >
                      {a.featured ? 'Featured' : 'Feature'}
                    </button>
                    <button type="button" onClick={() => adminDeleteContent('albums', a.id)} className="p-1.5 text-[#5A6B82]">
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
                <div key={pl.id} className="py-3 flex items-center justify-between gap-3 border-b border-[#DCE6F2] last:border-0">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#071B3A] truncate">{pl.title}</p>
                    <p className="text-xs text-[#5A6B82]">By {pl.ownerName} · {pl.trackIds.length} songs</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => adminSetPlaylistEditorial(pl.id, !pl.isEditorial)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold ${pl.isEditorial ? 'bg-[#236BCE] text-white' : 'bg-[#F5F7FA] text-[#071B3A]'}`}
                    >
                      {pl.isEditorial ? 'Recommended' : 'Set Recommended'}
                    </button>
                    <button type="button" onClick={() => adminDeleteContent('playlists', pl.id)} className="p-1.5 text-[#5A6B82]">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {contentSub === 'videos' && (
            <div className="ios-card p-6 space-y-2">
              {videos.map((v) => (
                <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE6F2] last:border-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <img src={v.thumbnailUrl} alt={v.title} className="w-16 h-10 rounded-lg object-cover" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#071B3A] truncate">{v.title}</p>
                      <p className="text-xs text-[#5A6B82]">{v.artistName} · {v.views} views</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => adminSetVideoFlags(v.id, { featured: !v.featured })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${v.featured ? 'bg-[#236BCE] text-white' : 'bg-[#F5F7FA] text-[#071B3A]'}`}
                    >
                      Featured
                    </button>
                    <button
                      type="button"
                      onClick={() => adminSetVideoFlags(v.id, { recommended: !v.recommended })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${v.recommended ? 'bg-[#071B3A] text-white' : 'bg-[#F5F7FA] text-[#071B3A]'}`}
                    >
                      Recommended
                    </button>
                    <button type="button" onClick={() => adminDeleteContent('videos', v.id)} className="p-1.5 text-[#5A6B82]">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* USERS, ARTISTS & CREATORS MANAGEMENT */}
      {tab === 'users' && (
        <div className="ios-card p-6 space-y-3">
          <h3 className="font-bold text-base text-[#071B3A]">Registered Members, Artists & Creators ({profiles.length})</h3>
          {profiles.map((p) => {
            const priv = allUsers.find((u) => u.uid === p.uid);
            return (
              <div key={p.uid} className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-[#DCE6F2] last:border-0">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#071B3A]">{p.displayName}</p>
                  <p className="text-xs text-[#5A6B82]">
                    {priv?.email || 'Public profile'} · {p.followersCount} followers
                    {priv?.suspended ? ' · Suspended' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={p.role}
                    onChange={(e) => adminSetUserRole(p.uid, e.target.value as AccountRole)}
                    className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-2.5 py-1 text-xs font-bold text-[#071B3A]"
                  >
                    <option value="listener">Listener</option>
                    <option value="artist">Artist</option>
                    <option value="creator">Creator</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => adminVerifyArtist(p.uid, !p.verified)}
                    className={`px-3 py-1 rounded-xl text-xs font-bold inline-flex items-center gap-1 ${
                      p.verified ? 'bg-emerald-50 text-emerald-700' : 'bg-[#F5F7FA] text-[#071B3A]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> {p.verified ? 'Verified' : 'Verify'}
                  </button>
                  <button
                    type="button"
                    onClick={() => adminSetProfileFeatured(p.uid, !p.featured)}
                    className={`px-3 py-1 rounded-xl text-xs font-bold inline-flex items-center gap-1 ${
                      p.featured ? 'bg-[#236BCE] text-white' : 'bg-[#F5F7FA] text-[#071B3A]'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" /> {p.featured ? 'Featured' : 'Feature'}
                  </button>
                  {priv && (
                    <button
                      type="button"
                      onClick={() => adminSetUserSuspended(p.uid, !priv.suspended)}
                      className={`px-3 py-1 rounded-xl text-xs font-bold inline-flex items-center gap-1 ${
                        priv.suspended ? 'bg-amber-100 text-amber-800' : 'bg-[#F5F7FA] text-[#5A6B82]'
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" /> {priv.suspended ? 'Unsuspend' : 'Suspend'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* K12 PAYMENTS & LIPILA RECONCILIATION */}
      {tab === 'finance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Verified K12 Payments</span>
              <h4 className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                {uploadPayments.filter((p) => p.status === 'paid').length}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Verified Upload Revenue</span>
              <h4 className="text-2xl font-extrabold text-[#071B3A] mt-1 tabular-nums">
                K{(uploadPayments.filter((p) => p.status === 'paid').length * 12).toLocaleString()} ZMW
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Pending / Failed</span>
              <h4 className="text-2xl font-extrabold text-amber-700 mt-1 tabular-nums">
                {uploadPayments.filter((p) => p.status !== 'paid').length}
              </h4>
            </div>
            <div className="ios-card p-5">
              <span className="text-xs text-[#5A6B82] font-semibold">Gateway Webhooks</span>
              <h4 className="text-2xl font-extrabold text-[#236BCE] mt-1 tabular-nums">
                {lipilaWebhooks.length}
              </h4>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div className="ios-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-[#236BCE]" /> K12 Mobile Money Payments &amp; Lipila Ledger
                </h3>
                <p className="text-xs text-[#5A6B82]">
                  Monitor real Lipila Mobile Money payments (MTN, Airtel, Zamtel) and reconcile pending transactions live.
                </p>
              </div>
              <button
                type="button"
                disabled={ledgerLoading}
                onClick={() => void loadLipilaLedger()}
                className="bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] font-bold px-4 py-2 rounded-xl text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#236BCE] ${ledgerLoading ? 'animate-spin' : ''}`} />
                Refresh Lipila Ledger
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex items-center gap-2 flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2">
                <Search className="w-4 h-4 text-[#5A6B82]" />
                <input
                  type="text"
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  placeholder="Search reference ID, phone number, email, or upload title..."
                  className="w-full bg-transparent text-xs text-[#142238] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'paid', label: 'Paid' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'insufficient_funds', label: 'Insufficient Funds' },
                  { id: 'failed', label: 'Failed' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPaymentStatusFilter(f.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                      paymentStatusFilter === f.id
                        ? 'bg-[#071B3A] text-white'
                        : 'bg-[#F5F7FA] text-[#5A6B82] hover:text-[#071B3A]'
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
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#5A6B82]">
                  Live Server Lipila Transactions ({lipilaTransactions.length})
                </h4>
                <div className="divide-y divide-[#DCE6F2] max-h-96 overflow-y-auto border border-[#DCE6F2] rounded-2xl px-3">
                  {lipilaTransactions
                    .filter((tx) => {
                      if (paymentStatusFilter !== 'all' && tx.status !== paymentStatusFilter) return false;
                      const q = paymentSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        tx.paymentReference.toLowerCase().includes(q) ||
                        (tx.phoneNumber || '').toLowerCase().includes(q) ||
                        (tx.userEmail || '').toLowerCase().includes(q)
                      );
                    })
                    .map((tx) => (
                      <div key={tx.paymentReference} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-[#071B3A] truncate">
                            K{tx.amount} {tx.currency} · {tx.paymentMethod} ({tx.phoneNumber})
                          </p>
                          <p className="text-[11px] text-[#5A6B82] truncate">
                            Ref: <span className="font-mono">{tx.paymentReference}</span> · {tx.userEmail || tx.userId}
                          </p>
                          <p className="text-[11px] text-[#5A6B82]">
                            {tx.uploadType.toUpperCase()} · {tx.statusMessage || tx.status}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <span
                            className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold capitalize ${
                              tx.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700'
                                : tx.status === 'pending'
                                  ? 'bg-[#EDF3FC] text-[#236BCE]'
                                  : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {tx.status.replace('_', ' ')}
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
                                  setStatusMessage(`Reconciled ${tx.paymentReference} against Lipila.`);
                                } catch (err) {
                                  setStatusMessage(err instanceof Error ? err.message : 'Reconciliation failed.');
                                } finally {
                                  setReconcilingRef(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#071B3A] text-white text-[11px] font-bold"
                            >
                              {reconcilingRef === tx.paymentReference ? 'Checking...' : 'Reconcile'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  {lipilaTransactions.length === 0 && (
                    <p className="py-6 text-center text-xs text-[#5A6B82]">No server Lipila transactions yet.</p>
                  )}
                </div>
              </div>

              {/* Firestore Upload Payments + Webhooks */}
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#5A6B82]">
                    Firestore Upload Payment Receipts ({uploadPayments.length})
                  </h4>
                  <div className="divide-y divide-[#DCE6F2] max-h-56 overflow-y-auto border border-[#DCE6F2] rounded-2xl px-3">
                    {uploadPayments
                      .filter((p) => {
                        if (paymentStatusFilter !== 'all' && p.status !== paymentStatusFilter) return false;
                        const q = paymentSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          p.paymentReference.toLowerCase().includes(q) ||
                          (p.phoneNumber || '').toLowerCase().includes(q) ||
                          (p.userEmail || '').toLowerCase().includes(q) ||
                          (p.title || '').toLowerCase().includes(q)
                        );
                      })
                      .map((p) => (
                        <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-bold text-[#071B3A] truncate">
                              {p.title || p.uploadType} · K{p.amount} {p.currency}
                            </p>
                            <p className="text-[11px] text-[#5A6B82] truncate">
                              {p.paymentMethod} ({p.phoneNumber}) · <span className="font-mono">{p.paymentReference}</span>
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-bold capitalize shrink-0 ${
                              p.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700'
                                : p.status === 'pending'
                                  ? 'bg-[#EDF3FC] text-[#236BCE]'
                                  : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {p.status.replace('_', ' ')}
                          </span>
                        </div>
                      ))}
                    {uploadPayments.length === 0 && (
                      <p className="py-5 text-center text-xs text-[#5A6B82]">No Firestore upload receipts yet.</p>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#5A6B82]">
                    Lipila Webhook Callback Logs ({lipilaWebhooks.length})
                  </h4>
                  <div className="divide-y divide-[#DCE6F2] max-h-40 overflow-y-auto border border-[#DCE6F2] rounded-2xl px-3">
                    {lipilaWebhooks.slice(0, 15).map((wh) => (
                      <div key={wh.id} className="py-2 flex items-center justify-between text-[11px]">
                        <span className="font-mono text-[#071B3A] truncate">{wh.paymentReference}</span>
                        <span className="text-[#5A6B82] shrink-0">
                          {wh.status} · {new Date(toMillis(wh.receivedAt)).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                    {lipilaWebhooks.length === 0 && (
                      <p className="py-4 text-center text-xs text-[#5A6B82]">No webhook callbacks logged yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="ios-card p-6 max-w-xl space-y-4">
            <h3 className="font-bold text-base text-[#071B3A]">Upload Fee &amp; Network Configuration</h3>
            <p className="text-xs text-[#5A6B82]">
              Song &amp; video upload fee is fixed at <strong className="text-[#071B3A]">K12 ZMW</strong> via Zambian Mobile Money (MTN, Airtel, Zamtel) processed through Lipila.
            </p>
            <div>
              <label className="block text-xs font-bold text-[#071B3A] mb-1">Adsterra Pop-under Script URL</label>
              <input
                type="url"
                value={popunderUrl}
                onChange={(e) => setPopunderUrl(e.target.value)}
                placeholder="https://..."
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238]"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                adminSaveSettings({
                  songPublishFeeZmw: 12,
                  adsterraPopunderUrl: popunderUrl,
                }).then(() => setStatusMessage('Upload fee and network settings saved.'))
              }
              className="w-full bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-3 rounded-xl text-xs"
            >
              Save Payment &amp; Network Settings
            </button>
          </div>
        </div>
      )}

      {/* ADMIN AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="ios-card p-6 space-y-3">
          <h3 className="font-bold text-base text-[#071B3A]">Administrator Action Logs ({adminLogs.length})</h3>
          {adminLogs.length === 0 ? (
            <p className="text-xs text-[#5A6B82]">No administrative actions logged yet.</p>
          ) : (
            <div className="divide-y divide-[#DCE6F2]">
              {adminLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-[#071B3A]">{log.action}</p>
                    <p className="text-[#5A6B82] truncate">
                      {log.targetType} {log.targetId ? `(${log.targetId})` : ''} {log.details ? `· ${log.details}` : ''}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#5A6B82] shrink-0">{log.adminEmail}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
