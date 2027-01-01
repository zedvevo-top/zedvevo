import React, { useState, useEffect } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import { triggerPostSaveRefresh } from '../../utils/refreshHelper';
import {
  CheckCircle2,
  Upload,
  LogIn,
  UserPlus,
  Eye,
  Mail,
  ShieldCheck,
  MapPin,
  Users,
  KeyRound,
  RefreshCw,
  AlertCircle,
  X,
  Music,
  Video,
  Disc,
  ListMusic,
  MessageSquare,
  Play,
  Share2,
  Check,
  ExternalLink,
  Youtube,
  Heart,
  Disc3,
} from 'lucide-react';
import { useZedvevo, SUPER_ADMIN_EMAILS, makeContentSlug, getEffectiveUploadFee } from '../../context/ZedvevoContext';
import { uploadDeviceFile } from '../../services/uploadService';
import { PublicProfile, YouTubeChannelVideo } from '../../types';
import { SmartImage } from '../SmartImage';
import { formatCompactMetric, formatFollowersMetric, formatViewsMetric } from '../../utils/formatMetrics';
import heroStudioImg from '../../assets/images/hero_zedvevo_studio_1797167435758.jpg';

interface ProfileViewProps {
  setActiveTab: (tab: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ setActiveTab }) => {
  const {
    firebaseUser,
    currentProfile,
    isAdmin,
    openAuthModal,
    updateMyProfile,
    updateMyAccountRole,
    changeUserEmailSecurely,
    sendPasswordReset,
    setOrUpdateAccountPassword,
    fetchProfileFollowers,
    fetchProfileFollowing,
    toggleFollowArtist,
    followedArtistIds,
    feedPosts,
    savedPostIds,
    myTracks,
    myAlbums,
    myPlaylists,
    myVideos,
    playTrack,
    openVideoInPlayer,
    shareContent,
    adminSettings,
  } = useZedvevo();
  const songFeeZmw = getEffectiveUploadFee(adminSettings, 'song');
  const videoFeeZmw = getEffectiveUploadFee(adminSettings, 'video');
  const [profileShareCopied, setProfileShareCopied] = useState(false);

  const [contentTab, setContentTab] = useState<'songs' | 'videos' | 'albums' | 'playlists' | 'posts'>('songs');

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarPct, setAvatarPct] = useState(0);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverPct, setCoverPct] = useState(0);
  const [switchingRole, setSwitchingRole] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [genre, setGenre] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [instagram, setInstagram] = useState('');
  const [tiktok, setTiktok] = useState('');
  const [facebook, setFacebook] = useState('');
  const [previewAvatarUrl, setPreviewAvatarUrl] = useState('');
  const [previewCoverUrl, setPreviewCoverUrl] = useState('');

  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [roleMsg, setRoleMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [newAuthEmail, setNewAuthEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailMsg, setEmailMsg] = useState('');
  const [resetMsg, setResetMsg] = useState('');
  const [newAccountPassword, setNewAccountPassword] = useState('');
  const [confirmAccountPassword, setConfirmAccountPassword] = useState('');
  const [existingAccountPassword, setExistingAccountPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState('');

  const [followModalType, setFollowModalType] = useState<'followers' | 'following' | null>(null);
  const [followModalList, setFollowModalList] = useState<PublicProfile[]>([]);
  const [loadingFollowList, setLoadingFollowList] = useState(false);
  const [followersList, setFollowersList] = useState<PublicProfile[]>([]);
  const [myChannelVideos, setMyChannelVideos] = useState<YouTubeChannelVideo[]>([]);
  const [myChannelLoading, setMyChannelLoading] = useState(false);
  const [myChannelMeta, setMyChannelMeta] = useState<{ title: string; url: string } | null>(null);

  useEffect(() => {
    const uid = currentProfile?.uid;
    if (!uid) {
      setFollowersList([]);
      return;
    }
    let cancelled = false;
    fetchProfileFollowers(uid)
      .then((list) => {
        if (!cancelled) setFollowersList(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentProfile?.uid, currentProfile?.followersCount, fetchProfileFollowers]);

  useEffect(() => {
    if (!currentProfile) return;
    setDisplayName(currentProfile.displayName || '');
    setUsername(currentProfile.username || '');
    setBio(currentProfile.bio || '');
    setLocation(currentProfile.location || '');
    setCountry(currentProfile.country || '');
    setCity(currentProfile.city || '');
    setGenre(currentProfile.genre || '');
    setContactEmail(currentProfile.contactEmail || '');
    setContactPhone(currentProfile.contactPhone || '');
    setWebsite(currentProfile.socialLinks?.website || '');
    setInstagram(currentProfile.socialLinks?.instagram || '');
    setTiktok(currentProfile.socialLinks?.tiktok || '');
    setFacebook(currentProfile.socialLinks?.facebook || '');
    setPreviewAvatarUrl(currentProfile.avatarUrl || '');
    setPreviewCoverUrl(currentProfile.coverUrl || '');
  }, [currentProfile]);

  const linkedYouTubeUrl =
    currentProfile?.youtubeChannelUrl || currentProfile?.socialLinks?.youtube || '';

  const refreshMyChannelVideos = async (forceRefresh = false) => {
    if (!currentProfile?.uid || !linkedYouTubeUrl) return;
    setMyChannelLoading(true);
    try {
      const res = await fetch(
        `/api/youtube/channel-videos?channel=${encodeURIComponent(linkedYouTubeUrl)}&uid=${encodeURIComponent(
          currentProfile.uid
        )}${forceRefresh ? '&refresh=1' : ''}`
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok) {
        setMyChannelMeta(json.channel ? { title: json.channel.title, url: json.channel.url } : null);
        setMyChannelVideos(Array.isArray(json.videos) ? json.videos : []);
      }
    } catch {
      // ignore transient network error
    } finally {
      setMyChannelLoading(false);
    }
  };

  useEffect(() => {
    if (!currentProfile?.uid || !linkedYouTubeUrl) {
      setMyChannelVideos([]);
      setMyChannelMeta(null);
      return;
    }
    let cancelled = false;
    setMyChannelLoading(true);
    fetch(
      `/api/youtube/channel-videos?channel=${encodeURIComponent(linkedYouTubeUrl)}&uid=${encodeURIComponent(
        currentProfile.uid
      )}`
    )
      .then((res) => res.json().catch(() => ({})).then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (cancelled || !ok || !json?.ok) return;
        setMyChannelMeta(json.channel ? { title: json.channel.title, url: json.channel.url } : null);
        setMyChannelVideos(Array.isArray(json.videos) ? json.videos : []);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setMyChannelLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProfile?.uid, linkedYouTubeUrl]);

  if (!firebaseUser) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-5">
        <div className="ios-card p-8 space-y-4">
          <h2 className="font-display text-2xl font-extrabold text-white">Sign In to Zedvevo</h2>
          <p className="text-xs text-zinc-400">
            Sign in or register an Artist, Creator, or Listener account to manage your profile, follow artists, and upload music or videos.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="zed-btn-gold font-extrabold px-6 py-3 rounded-full text-xs inline-flex items-center justify-center gap-2 shadow-md transition-colors"
            >
              <LogIn className="w-4 h-4" /> Sign In
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('register')}
              className="bg-[#D946EF] hover:bg-[#E879F9] text-white font-bold px-6 py-3 rounded-full text-xs inline-flex items-center justify-center gap-2 shadow-md transition-colors"
            >
              <UserPlus className="w-4 h-4" /> Create Account
            </button>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('zedvevo:open-contribute'))}
            className="w-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 font-bold px-6 py-2.5 rounded-full text-xs inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Heart className="w-4 h-4 fill-rose-400/80 text-rose-300" /> Contribute to Zedvevo
          </button>
        </div>
      </div>
    );
  }

  if (!currentProfile) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="ios-card p-8 space-y-3">
          <RefreshCw className="w-8 h-8 text-[#C8F900] mx-auto animate-spin" />
          <h2 className="font-display text-lg font-extrabold text-white">Loading your profile...</h2>
          <p className="text-xs text-zinc-400">
            Preparing your Zedvevo profile for <strong className="text-white">{firebaseUser.email}</strong>.
          </p>
        </div>
      </div>
    );
  }

  const isPasswordProvider = firebaseUser.providerData.some((p) => p.providerId === 'password');

  const openFollowList = async (type: 'followers' | 'following') => {
    setFollowModalType(type);
    setLoadingFollowList(true);
    try {
      const list =
        type === 'followers'
          ? await fetchProfileFollowers(currentProfile.uid)
          : await fetchProfileFollowing(currentProfile.uid);
      setFollowModalList(list);
    } catch {
      setFollowModalList([]);
    } finally {
      setLoadingFollowList(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = e.target.files?.[0];
    window.setTimeout(() => {
      try {
        inputEl.value = '';
      } catch {
        // Ignore DOM cleanup errors
      }
    }, 0);
    if (!file) return;
    setUploadingAvatar(true);
    setAvatarPct(5);
    try {
      const uploaded = await uploadDeviceFile(file, (pct) => setAvatarPct(pct));
      setPreviewAvatarUrl(uploaded.url);
      await updateMyProfile({ avatarUrl: uploaded.url });
      setProfileMsg('Profile photo updated.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Unable to upload profile photo.');
    } finally {
      setUploadingAvatar(false);
      setAvatarPct(0);
    }
  };

  const handleCoverChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = e.target.files?.[0];
    window.setTimeout(() => {
      try {
        inputEl.value = '';
      } catch {
        // Ignore DOM cleanup errors
      }
    }, 0);
    if (!file) return;
    setUploadingCover(true);
    setCoverPct(5);
    try {
      const uploaded = await uploadDeviceFile(file, (pct) => setCoverPct(pct));
      setPreviewCoverUrl(uploaded.url);
      await updateMyProfile({ coverUrl: uploaded.url });
      setProfileMsg('Cover banner updated.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Unable to upload cover banner.');
    } finally {
      setUploadingCover(false);
      setCoverPct(0);
    }
  };

  const handleRoleSwitch = async (nextRole: 'listener' | 'artist' | 'creator' | 'label' | 'influencer') => {
    if (nextRole === currentProfile.role) return;
    setSwitchingRole(true);
    setProfileMsg('');
    setRoleMsg(null);
    try {
      await updateMyAccountRole(nextRole);
      const labelMap: Record<typeof nextRole, string> = {
        listener: 'Music Listener / Fan',
        artist: 'Artist',
        creator: 'Content Creator',
        label: 'Record Label',
        influencer: 'Influencer',
      };
      const successText = `Role updated to ${labelMap[nextRole]}. Interface permissions are active and all songs, followers, and uploads remain intact.`;
      setProfileMsg(successText);
      setRoleMsg({ type: 'success', text: successText });
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Unable to switch role.';
      setProfileMsg(errText);
      setRoleMsg({ type: 'error', text: errText });
    } finally {
      setSwitchingRole(false);
    }
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingProfile(true);
    setProfileMsg('');
    try {
      const computedLocation =
        location.trim() || [city.trim(), country.trim()].filter(Boolean).join(', ');
      await updateMyProfile({
        displayName: displayName.trim() || currentProfile.displayName,
        username: username.trim().replace(/^@/, ''),
        bio: bio.trim(),
        location: computedLocation,
        country: country.trim(),
        city: city.trim(),
        genre: genre.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        socialLinks: {
          website: website.trim(),
          instagram: instagram.trim(),
          tiktok: tiktok.trim(),
          facebook: facebook.trim(),
          youtube: currentProfile.socialLinks?.youtube || currentProfile.youtubeChannelUrl || '',
        },
        youtubeChannelUrl: currentProfile.youtubeChannelUrl || '',
        youtubeChannelId: currentProfile.youtubeChannelId || '',
        avatarUrl: previewAvatarUrl,
        coverUrl: previewCoverUrl,
      });
      setProfileMsg('Profile saved and published.');
      setShowPreviewModal(false);
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAuthEmail.trim()) return;
    setEmailLoading(true);
    setEmailMsg('');
    try {
      const msg = await changeUserEmailSecurely(newAuthEmail.trim(), currentPassword || undefined);
      setEmailMsg(msg);
      setNewAuthEmail('');
      setCurrentPassword('');
    } catch (err) {
      setEmailMsg(err instanceof Error ? err.message : 'Email verification update failed.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!firebaseUser.email) return;
    setResetMsg('');
    try {
      await sendPasswordReset(firebaseUser.email);
      setResetMsg(`Password reset email sent to ${firebaseUser.email}.`);
    } catch (err) {
      setResetMsg(err instanceof Error ? err.message : 'Failed to send password reset email.');
    }
  };

  const needsSuperAdminEmailActivation = Boolean(
    firebaseUser.email &&
      !firebaseUser.emailVerified &&
      SUPER_ADMIN_EMAILS.has(firebaseUser.email.trim().toLowerCase()) &&
      !isAdmin
  );

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6 pb-36">
      {needsSuperAdminEmailActivation && (
        <div className="rounded-2xl bg-[#D946EF]/15 border border-[#D946EF]/35 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#C8F900]" /> Super Admin Activation Available ({firebaseUser.email})
            </p>
            <p className="text-[11px] text-zinc-300">
              Confirm email ownership once via a password link to unlock Super Admin controls.
            </p>
            {resetMsg && <p className="text-[11px] font-bold text-emerald-300">{resetMsg}</p>}
          </div>
          <button
            type="button"
            onClick={handlePasswordReset}
            className="zed-btn-gold font-extrabold px-4 py-2 rounded-full text-xs shrink-0 transition-colors"
          >
            Send Admin Activation Link
          </button>
        </div>
      )}

      {/* Summary Header Card */}
      <div className="ios-card overflow-hidden">
        <div className="h-32 sm:h-44 zed-discover-gradient relative overflow-hidden">
          <SmartImage
            src={previewCoverUrl || heroStudioImg}
            fallbackSrc={heroStudioImg}
            alt={`${currentProfile.displayName} cover`}
            priority
            fallbackType="banner"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#11111A] via-[#05050A]/45 to-transparent" />
          <label className="absolute bottom-3 right-3 z-10 bg-[#0B0B12]/85 hover:bg-[#151520] text-white border border-white/15 text-[11px] font-bold px-3.5 py-1.5 rounded-full cursor-pointer shadow tabular-nums backdrop-blur-md">
            {uploadingCover ? `Uploading ${coverPct}%...` : 'Change Cover'}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCoverChange} className="hidden" />
          </label>
        </div>

        <div className="p-6 md:p-8 -mt-12 flex flex-col sm:flex-row items-center sm:items-end gap-5 relative z-10">
          <div className="relative shrink-0 text-center">
            {previewAvatarUrl ? (
              <SmartImage
                src={previewAvatarUrl}
                alt={currentProfile.displayName}
                priority
                fallbackType="avatar"
                fallbackLabel={currentProfile.displayName}
                className="w-24 h-24 rounded-3xl object-cover ring-4 ring-[#11111A] shadow-lg bg-[#151520]"
              />
            ) : (
              <div className="w-24 h-24 rounded-3xl bg-[#181826] text-[#C8F900] font-extrabold text-3xl flex items-center justify-center ring-4 ring-[#11111A] shadow-lg border border-white/10">
                {currentProfile.displayName.charAt(0).toUpperCase()}
              </div>
            )}
            <label className="mt-2 block text-[11px] font-bold text-[#C8F900] cursor-pointer hover:underline tabular-nums">
              {uploadingAvatar ? `Uploading ${avatarPct}%...` : 'Change Photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarChange} className="hidden" />
            </label>
          </div>

          <div className="text-center sm:text-left flex-1">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <h2 className="font-display text-2xl font-extrabold text-white flex items-center justify-center sm:justify-start gap-1.5">
                {currentProfile.displayName}
                {currentProfile.verified && <MetaVerifiedBadge className="w-5 h-5 shrink-0 inline-block" />}
              </h2>
              <button
                type="button"
                onClick={async () => {
                  const slug = currentProfile.username || makeContentSlug(currentProfile.displayName, currentProfile.uid);
                  const res = await shareContent({
                    type: currentProfile.role === 'artist' || currentProfile.role === 'creator' ? 'artist' : 'profile',
                    id: currentProfile.uid,
                    slug,
                    title: currentProfile.displayName,
                    description:
                      currentProfile.bio ||
                      `Follow ${currentProfile.displayName} on Zedvevo for music, videos & updates.`,
                    imageUrl: previewAvatarUrl || currentProfile.avatarUrl || previewCoverUrl || currentProfile.coverUrl,
                    authorName: currentProfile.displayName,
                  });
                  if (res.method === 'clipboard') {
                    setProfileShareCopied(true);
                    setTimeout(() => setProfileShareCopied(false), 2400);
                  }
                }}
                className="px-3.5 py-1 rounded-full bg-[#151520] hover:bg-white/10 text-white text-[11px] font-bold inline-flex items-center gap-1 border border-white/15 transition-colors"
              >
                {profileShareCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5 text-[#C8F900]" />}
                {profileShareCopied ? 'Link Copied' : 'Share Profile'}
              </button>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('zedvevo:open-contribute'))}
                className="px-3.5 py-1 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
              >
                <Heart className="w-3.5 h-3.5 fill-rose-400/80 text-rose-300" /> Contribute
              </button>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              {firebaseUser.email} · <span className="capitalize font-semibold text-white">{currentProfile.role}</span>
              {isAdmin ? ' · Administrator' : ''}
            </p>
            {linkedYouTubeUrl && (
              <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <a
                  href={myChannelMeta?.url || linkedYouTubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[11px] font-bold border border-rose-400/35"
                >
                  <Youtube className="w-3.5 h-3.5" />
                  {myChannelMeta?.title ? `YouTube · ${myChannelMeta.title}` : 'Linked YouTube Channel'}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs">
              <button
                type="button"
                onClick={() => void openFollowList('followers')}
                className="font-bold text-white hover:text-[#C8F900] tabular-nums inline-flex items-center gap-1 transition-colors"
              >
                <Users className="w-3.5 h-3.5 text-[#C8F900]" />
                {formatFollowersMetric(
                  Array.isArray(currentProfile.followerIds)
                    ? followersList.length
                    : Math.max(currentProfile.followersCount || 0, followersList.length)
                )}
              </button>
              <button
                type="button"
                onClick={() => void openFollowList('following')}
                className="font-bold text-white hover:text-[#C8F900] tabular-nums transition-colors"
              >
                {formatCompactMetric(
                  Array.isArray(currentProfile.followingIds)
                    ? currentProfile.followingIds.length
                    : currentProfile.followingCount || 0
                )}{' '}
                Following
              </button>
            </div>
            {followersList.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-[11px] text-zinc-400">
                <span className="font-semibold text-white">Followers:</span>
                {followersList.slice(0, 6).map((follower) => (
                  <button
                    key={follower.uid}
                    type="button"
                    onClick={() => void openFollowList('followers')}
                    className="px-2.5 py-0.5 rounded-full bg-[#151520] hover:bg-white/10 border border-white/10 text-zinc-200 font-semibold truncate max-w-[140px]"
                  >
                    {follower.displayName}
                  </button>
                ))}
                {followersList.length > 6 && (
                  <button
                    type="button"
                    onClick={() => void openFollowList('followers')}
                    className="text-[#C8F900] font-bold hover:underline"
                  >
                    +{followersList.length - 6} more
                  </button>
                )}
              </div>
            )}
            <div className="mt-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                {(
                  [
                    { id: 'listener', label: 'Listener / Fan' },
                    { id: 'artist', label: 'Artist' },
                    { id: 'creator', label: 'Content Creator' },
                    { id: 'label', label: 'Record Label' },
                    { id: 'influencer', label: 'Influencer' },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={switchingRole}
                    onClick={() => void handleRoleSwitch(r.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                      currentProfile.role === r.id
                        ? 'bg-[#C8F900] text-[#05050A]'
                        : 'bg-[#151520] text-zinc-400 hover:text-white border border-white/10'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-zinc-400">
                Switch roles anytime without losing existing music, videos, posts, or followers.
              </p>
              {roleMsg && (
                <p
                  className={`text-xs font-semibold rounded-xl px-3 py-2 border ${
                    roleMsg.type === 'success'
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                  }`}
                >
                  {roleMsg.text}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Studio Quick Action Bar */}
      <div className="ios-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-sm text-white">
            {currentProfile.role === 'label'
              ? 'Record Label Roster & Studio'
              : currentProfile.role === 'artist' || currentProfile.role === 'creator' || currentProfile.role === 'influencer'
                ? 'Artist & Creator Publishing Studio'
                : 'Upload Music, Videos & Social Reels'}
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            {currentProfile.role === 'label'
              ? 'Manage your signed artists, publish music & videos, and track streaming performance.'
              : isAdmin || (songFeeZmw <= 0 && videoFeeZmw <= 0)
                ? 'Upload songs with automatic Zedvevo audio jingle branding and music videos free without payment.'
                : `Upload songs (${songFeeZmw <= 0 ? 'Free' : `K${songFeeZmw} ZMW`}) with automatic Zedvevo audio jingle branding or music videos (${videoFeeZmw <= 0 ? 'Free' : `K${videoFeeZmw} ZMW`}) via Mobile Money.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {savedPostIds.size > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className="bg-[#151520] hover:bg-white/10 border border-white/15 text-white font-bold px-4 py-2.5 rounded-full text-xs tabular-nums"
            >
              Saved Posts ({feedPosts.filter((p) => savedPostIds.has(p.id)).length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('routenote')}
            className="bg-[#D946EF] hover:bg-[#E879F9] text-white font-bold px-4 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Disc3 className="w-3.5 h-3.5" /> Music Distribution
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('artist_dashboard')}
            className="zed-btn-gold font-extrabold px-5 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" /> Open Studio
          </button>
        </div>
      </div>

      {/* My Uploaded Content Hub */}
      {(() => {
        const myPosts = feedPosts.filter((p) => p.userId === currentProfile.uid);
        const totalUploads =
          myTracks.length + myVideos.length + myChannelVideos.length + myAlbums.length + myPlaylists.length + myPosts.length;
        return (
          <div className="ios-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display font-extrabold text-base text-white">
                  My Uploaded Content ({totalUploads})
                </h3>
                <p className="text-xs text-zinc-400">
                  All music tracks, videos, albums, playlists, and community posts published from your account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('artist_dashboard')}
                className="text-xs font-bold text-[#C8F900] hover:underline"
              >
                Manage in Studio
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {(
                [
                  { id: 'songs', label: `Songs (${myTracks.length})`, icon: <Music className="w-3.5 h-3.5" /> },
                  { id: 'videos', label: `Videos (${myVideos.length + myChannelVideos.length})`, icon: <Video className="w-3.5 h-3.5" /> },
                  { id: 'albums', label: `Albums (${myAlbums.length})`, icon: <Disc className="w-3.5 h-3.5" /> },
                  { id: 'playlists', label: `Playlists (${myPlaylists.length})`, icon: <ListMusic className="w-3.5 h-3.5" /> },
                  { id: 'posts', label: `Posts (${myPosts.length})`, icon: <MessageSquare className="w-3.5 h-3.5" /> },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setContentTab(tab.id)}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                    contentTab === tab.id
                      ? 'bg-[#C8F900] text-[#05050A]'
                      : 'bg-[#151520] text-zinc-400 hover:text-white border border-white/10'
                  }`}
                >
                  {tab.icon} {tab.label}
                </button>
              ))}
            </div>

            {contentTab === 'songs' && (
              myTracks.length === 0 ? (
                <p className="text-xs text-zinc-400">No songs uploaded yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {myTracks.map((track) => (
                    <div
                      key={track.id}
                      onClick={() => playTrack(track, myTracks)}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10 hover:border-[#C8F900]/40 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <SmartImage
                          src={track.coverUrl}
                          mobileSrc={track.mobileThumbnailUrl}
                          variant="thumb"
                          alt={track.imageAlt || track.title}
                          fallbackType="music"
                          className="w-11 h-11 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{track.title}</p>
                          <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                            {track.genre} · {track.plays.toLocaleString()} plays ·{' '}
                            {track.isPublished ? 'Published' : 'Draft'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playTrack(track, myTracks);
                        }}
                        className="px-3.5 py-1.5 rounded-full zed-btn-gold text-xs font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <Play className="w-3 h-3 fill-current" /> Play
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}

            {contentTab === 'videos' && (
              <div className="space-y-4">
                {myVideos.length === 0 && myChannelVideos.length === 0 && !linkedYouTubeUrl && (
                  <p className="text-xs text-zinc-400">No videos uploaded yet.</p>
                )}

                {myVideos.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {myVideos.map((vid) => (
                      <div
                        key={vid.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <SmartImage
                            src={vid.thumbnailUrl}
                            mobileSrc={vid.mobileThumbnailUrl}
                            variant="thumb"
                            youtubeId={vid.youtubeId}
                            alt={vid.imageAlt || vid.title}
                            fallbackType="video"
                            className="w-16 h-10 rounded-xl object-cover shrink-0 bg-[#0B0B12]"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{vid.title}</p>
                            <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                              {vid.category} · {vid.views.toLocaleString()} views
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            openVideoInPlayer({ kind: 'zedvevo', id: vid.id });
                            setActiveTab('videos');
                          }}
                          className="px-3.5 py-1.5 rounded-full bg-[#D946EF] hover:bg-[#E879F9] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors"
                        >
                          <Play className="w-3 h-3 fill-current" /> Watch
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {linkedYouTubeUrl && (
                  <div className="space-y-2.5 pt-2 border-t border-white/10">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                        <Youtube className="w-4 h-4 text-rose-400" />
                        {myChannelMeta?.title ? `${myChannelMeta.title} (YouTube)` : 'YouTube Channel Videos'} (
                        {myChannelVideos.length})
                      </p>
                      <button
                        type="button"
                        disabled={myChannelLoading}
                        onClick={() => void refreshMyChannelVideos(true)}
                        className="px-3 py-1 rounded-full bg-[#151520] hover:bg-white/10 border border-white/15 text-white text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <RefreshCw className={`w-3 h-3 ${myChannelLoading ? 'animate-spin' : ''}`} />
                        {myChannelLoading ? 'Syncing...' : 'Refresh'}
                      </button>
                    </div>
                    {myChannelLoading && myChannelVideos.length === 0 ? (
                      <p className="text-xs text-zinc-400">Loading YouTube channel videos...</p>
                    ) : myChannelVideos.length === 0 ? (
                      <p className="text-xs text-zinc-400">No public videos returned yet from your linked YouTube channel.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {myChannelVideos.map((yt) => (
                          <div
                            key={yt.youtubeId}
                            className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <SmartImage
                                src={yt.thumbnailUrl}
                                variant="thumb"
                                youtubeId={yt.youtubeId}
                                alt={yt.title}
                                fallbackType="video"
                                className="w-16 h-10 rounded-xl object-cover shrink-0 bg-[#0B0B12]"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">{yt.title}</p>
                                <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                                  {formatViewsMetric(yt.viewCount || 0)}
                                  {yt.duration ? ` · ${yt.duration}` : ''}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                openVideoInPlayer({ kind: 'youtube', video: yt });
                                setActiveTab('videos');
                              }}
                              className="px-3.5 py-1.5 rounded-full bg-[#D946EF] hover:bg-[#E879F9] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors"
                            >
                              <Play className="w-3 h-3 fill-current" /> Watch
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {contentTab === 'albums' && (
              myAlbums.length === 0 ? (
                <p className="text-xs text-zinc-400">No albums published yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {myAlbums.map((alb) => (
                    <div
                      key={alb.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <SmartImage
                          src={alb.coverUrl}
                          mobileSrc={alb.mobileThumbnailUrl}
                          variant="thumb"
                          alt={alb.imageAlt || alb.title}
                          fallbackType="music"
                          className="w-11 h-11 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{alb.title}</p>
                          <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                            {alb.trackIds.length} songs · {alb.genre}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('music')}
                        className="px-3.5 py-1.5 rounded-full bg-[#181826] hover:bg-white/10 border border-white/15 text-white text-xs font-bold shrink-0"
                      >
                        View
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}

            {contentTab === 'playlists' && (
              myPlaylists.length === 0 ? (
                <p className="text-xs text-zinc-400">No playlists created yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {myPlaylists.map((pl) => (
                    <div
                      key={pl.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{pl.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                          {pl.trackIds.length} tracks · {pl.isPublic ? 'Public' : 'Private'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('library')}
                        className="px-3.5 py-1.5 rounded-full bg-[#181826] hover:bg-white/10 border border-white/15 text-white text-xs font-bold shrink-0"
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}

            {contentTab === 'posts' && (
              myPosts.length === 0 ? (
                <p className="text-xs text-zinc-400">No community feed posts published yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {myPosts.map((post) => (
                    <div
                      key={post.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#151520] border border-white/10"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-white line-clamp-2">{post.content}</p>
                        <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                          {post.likes} likes · {post.commentsCount} comments · {post.reposts || 0} shares
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('feed')}
                        className="px-3.5 py-1.5 rounded-full bg-[#181826] hover:bg-white/10 border border-white/15 text-white text-xs font-bold shrink-0"
                      >
                        Feed
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        );
      })()}

      {/* Profile Editing with Live Preview */}
      <form onSubmit={handleSaveProfile} className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h3 className="font-display font-extrabold text-base text-white">Edit Public Profile</h3>
            <p className="text-xs text-zinc-400">Preview changes before publishing them to your artist/creator page.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowPreviewModal(true)}
            className="bg-[#151520] hover:bg-white/10 border border-white/15 text-white font-bold text-xs px-4 py-2 rounded-full inline-flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5 text-[#C8F900]" /> Preview Profile
          </button>
        </div>

        {profileMsg && (
          <p className="text-xs font-semibold text-[#C8F900] bg-[#C8F900]/10 border border-[#C8F900]/30 rounded-xl px-4 py-2.5">
            {profileMsg}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">Display / Artist Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">Username Handle</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. yomapsmusic"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">Country</label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Zambia"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">City</label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Lusaka"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">Primary Genre / Niche</label>
            <input
              type="text"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              placeholder="Afropop, Hip-Hop, Gospel..."
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">Display Location</label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Lusaka, Zambia"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">Booking / Contact Email</label>
            <input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="bookings@artist.com"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-200 block mb-1">Booking / Contact Phone</label>
            <input
              type="text"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+260..."
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-zinc-200 block mb-1">Bio</label>
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={3}
            placeholder="Tell listeners about your sound and journey..."
            className="w-full bg-[#151520] border border-white/15 rounded-2xl p-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
            placeholder="Instagram handle"
            className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
          />
          <input
            type="text"
            value={tiktok}
            onChange={(e) => setTiktok(e.target.value)}
            placeholder="TikTok handle"
            className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
          />
          <input
            type="text"
            value={facebook}
            onChange={(e) => setFacebook(e.target.value)}
            placeholder="Facebook page"
            className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="submit"
            disabled={savingProfile}
            className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-50 text-[#05050A] font-extrabold px-6 py-2.5 rounded-full text-xs transition-colors"
          >
            {savingProfile ? 'Saving...' : 'Save Profile Changes'}
          </button>
        </div>
      </form>

      {/* Secure Account Email & Password Security */}
      <div className="ios-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#C8F900]" />
            <h3 className="font-display font-extrabold text-base text-white">Account Security</h3>
          </div>
          <button
            type="button"
            onClick={() => void handlePasswordReset()}
            className="bg-[#151520] hover:bg-white/10 border border-white/15 text-white font-bold px-3.5 py-2 rounded-full text-xs inline-flex items-center gap-1.5"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#C8F900]" /> Send Password Reset Email
          </button>
        </div>

        <p className="text-xs text-zinc-400">
          Current sign-in email: <strong className="text-white">{firebaseUser.email}</strong>
          {' · '}
          <span className="font-semibold text-white">
            {isPasswordProvider ? 'Email & Password Enabled' : 'Link an Email Password Below'}
          </span>
        </p>

        {resetMsg && (
          <p className="text-xs font-semibold text-[#C8F900] bg-[#C8F900]/10 border border-[#C8F900]/30 rounded-xl px-4 py-2.5">
            {resetMsg}
          </p>
        )}

        {/* Set / Link or Update Email Password */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPasswordMsg('');
            if (newAccountPassword.length < 6) {
              setPasswordMsg('Password must be at least 6 characters.');
              return;
            }
            if (newAccountPassword !== confirmAccountPassword) {
              setPasswordMsg('New passwords do not match.');
              return;
            }
            setPasswordBusy(true);
            try {
              await setOrUpdateAccountPassword(newAccountPassword, existingAccountPassword || undefined);
              setPasswordMsg(
                isPasswordProvider
                  ? 'Sign-in password updated successfully.'
                  : 'Email & password sign-in is now linked to your account. You can sign in using your email and password anytime.'
              );
              setNewAccountPassword('');
              setConfirmAccountPassword('');
              setExistingAccountPassword('');
            } catch (err) {
              setPasswordMsg(err instanceof Error ? err.message : 'Unable to save password.');
            } finally {
              setPasswordBusy(false);
            }
          }}
          className="bg-[#151520] border border-white/10 rounded-2xl p-4 space-y-3"
        >
          <div>
            <h4 className="text-xs font-extrabold text-white">
              {isPasswordProvider ? 'Change Sign-In Password' : 'Link Email & Password Login'}
            </h4>
            <p className="text-[11px] text-zinc-400">
              {isPasswordProvider
                ? 'Update the password used for your Zedvevo email login.'
                : 'Add a password to your Google account so you can also sign in directly with email and password.'}
            </p>
          </div>
          {passwordMsg && (
            <p className="text-xs font-semibold text-[#C8F900] bg-[#0B0B12] border border-[#C8F900]/30 rounded-xl px-3 py-2">
              {passwordMsg}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {isPasswordProvider && (
              <input
                type="password"
                value={existingAccountPassword}
                onChange={(e) => setExistingAccountPassword(e.target.value)}
                placeholder="Current password..."
                className="bg-[#0B0B12] border border-white/15 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            )}
            <input
              type="password"
              required
              minLength={6}
              value={newAccountPassword}
              onChange={(e) => setNewAccountPassword(e.target.value)}
              placeholder="New password (min 6 chars)"
              className="bg-[#0B0B12] border border-white/15 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
            <input
              type="password"
              required
              minLength={6}
              value={confirmAccountPassword}
              onChange={(e) => setConfirmAccountPassword(e.target.value)}
              placeholder="Confirm new password"
              className="bg-[#0B0B12] border border-white/15 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <button
            type="submit"
            disabled={passwordBusy}
            className="bg-[#D946EF] hover:bg-[#E879F9] disabled:opacity-50 text-white font-bold px-4 py-2 rounded-full text-xs transition-colors"
          >
            {passwordBusy ? 'Saving...' : isPasswordProvider ? 'Update Password' : 'Link Email & Password'}
          </button>
        </form>

        <form onSubmit={handleEmailChange} className="space-y-3 border-t border-white/10 pt-4">
          <h4 className="text-xs font-extrabold text-white">Update Account Email</h4>
          {emailMsg && (
            <p className="text-xs font-semibold text-[#C8F900] bg-[#C8F900]/10 border border-[#C8F900]/30 rounded-xl px-4 py-2.5">
              {emailMsg}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5">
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
              <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5">
                <KeyRound className="w-4 h-4 text-zinc-400" />
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password (required)..."
                  className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                />
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={emailLoading}
            className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-50 text-[#05050A] font-extrabold px-5 py-2.5 rounded-full text-xs transition-colors"
          >
            {emailLoading ? 'Verifying...' : 'Send Verification & Update Email'}
          </button>
        </form>
      </div>

      {/* Followers / Following Modal */}
      {followModalType && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ios-sheet max-w-md w-full p-5 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h4 className="font-display font-bold text-base text-white capitalize">
                {followModalType} ({formatCompactMetric(followModalList.length)})
              </h4>
              <button
                type="button"
                onClick={() => setFollowModalType(null)}
                className="w-8 h-8 rounded-full bg-[#151520] hover:bg-white/10 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingFollowList ? (
              <p className="text-xs text-zinc-400 py-6 text-center">Loading...</p>
            ) : followModalList.length === 0 ? (
              <p className="text-xs text-zinc-400 py-6 text-center">
                {followModalType === 'followers' ? 'No followers yet.' : 'You are not following anyone yet.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {followModalList.map((person) => {
                  const isFollowing = followedArtistIds.has(person.uid);
                  return (
                    <div key={person.uid} className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-[#151520] border border-white/10">
                      <div className="flex items-center gap-3 min-w-0">
                        {person.avatarUrl ? (
                          <SmartImage
                            src={person.avatarUrl}
                            alt={person.displayName}
                            fallbackType="avatar"
                            fallbackLabel={person.displayName}
                            className="w-10 h-10 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#181826] text-[#C8F900] font-bold flex items-center justify-center shrink-0 border border-white/10">
                            {person.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{person.displayName}</p>
                          <p className="text-[11px] text-zinc-400 capitalize truncate">
                            {person.role} · {formatFollowersMetric(person.followersCount)}
                          </p>
                        </div>
                      </div>
                      {person.uid !== currentProfile.uid && (
                        <button
                          type="button"
                          onClick={() => void toggleFollowArtist(person.uid)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 transition-colors ${
                            isFollowing
                              ? 'bg-[#181826] border border-white/15 text-white hover:bg-white/10'
                              : 'zed-btn-gold'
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
        </div>
      )}

      {/* Live Preview Modal */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ios-sheet max-w-lg w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <h4 className="font-display font-bold text-sm text-white">Profile Preview</h4>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="w-8 h-8 rounded-full bg-[#151520] hover:bg-white/10 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="h-32 zed-discover-gradient relative overflow-hidden">
              <SmartImage
                src={previewCoverUrl || heroStudioImg}
                fallbackSrc={heroStudioImg}
                alt="Profile cover preview"
                fallbackType="banner"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#11111A] via-transparent to-transparent" />
            </div>
            <div className="px-6 pb-6 -mt-10 space-y-3 relative z-10">
              <div className="flex items-end gap-3">
                {previewAvatarUrl ? (
                  <SmartImage
                    src={previewAvatarUrl}
                    alt={displayName}
                    fallbackType="avatar"
                    fallbackLabel={displayName}
                    className="w-20 h-20 rounded-2xl object-cover ring-4 ring-[#11111A] shadow-lg bg-[#151520]"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-[#181826] text-[#C8F900] font-bold text-2xl flex items-center justify-center ring-4 ring-[#11111A] shadow-lg border border-white/10">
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
                {(location || city || country) && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#C8F900]" />
                    {location || [city, country].filter(Boolean).join(', ')}
                  </span>
                )}
              </div>

              <p className="text-xs text-zinc-300 bg-[#151520] border border-white/10 p-3.5 rounded-2xl">
                {bio || 'No biography written yet.'}
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPreviewModal(false)}
                  className="px-4 py-2 rounded-full bg-[#151520] border border-white/15 text-white text-xs font-bold"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={() => void handleSaveProfile()}
                  className="px-5 py-2 rounded-full zed-btn-gold text-xs font-extrabold"
                >
                  {savingProfile ? 'Saving...' : 'Confirm & Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
