import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { uploadDeviceFile } from '../../services/uploadService';
import { PublicProfile } from '../../types';

interface ProfileViewProps {
  setActiveTab: (tab: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ setActiveTab }) => {
  const {
    firebaseUser,
    needsEmailVerification,
    currentProfile,
    isAdmin,
    openAuthModal,
    updateMyProfile,
    updateMyAccountRole,
    changeUserEmailSecurely,
    sendPasswordReset,
    resendVerificationEmail,
    refreshAuthVerification,
    fetchProfileFollowers,
    fetchProfileFollowing,
    toggleFollowArtist,
    followedArtistIds,
  } = useZedvevo();

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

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

  const [newAuthEmail, setNewAuthEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailMsg, setEmailMsg] = useState('');
  const [resetMsg, setResetMsg] = useState('');

  const [followModalType, setFollowModalType] = useState<'followers' | 'following' | null>(null);
  const [followModalList, setFollowModalList] = useState<PublicProfile[]>([]);
  const [loadingFollowList, setLoadingFollowList] = useState(false);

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

  if (!firebaseUser) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-5">
        <div className="ios-card p-8 space-y-4">
          <h2 className="font-display text-2xl font-extrabold text-[#071B3A]">Sign In to Zedvevo</h2>
          <p className="text-xs text-[#5A6B82]">
            Sign in or register an Artist, Creator, or Listener account to manage your profile, follow artists, and upload music or videos.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-6 py-3 rounded-2xl text-xs inline-flex items-center justify-center gap-2 shadow-md"
            >
              <LogIn className="w-4 h-4" /> Sign In
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('register')}
              className="bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-bold px-6 py-3 rounded-2xl text-xs inline-flex items-center justify-center gap-2 shadow-md"
            >
              <UserPlus className="w-4 h-4" /> Create Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (needsEmailVerification || !currentProfile) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="ios-card p-8 space-y-4">
          <AlertCircle className="w-10 h-10 text-[#236BCE] mx-auto" />
          <h2 className="font-display text-xl font-extrabold text-[#071B3A]">Verify Your Email</h2>
          <p className="text-xs text-[#5A6B82]">
            A verification link was sent to <strong className="text-[#071B3A]">{firebaseUser.email}</strong>. Click the link in your inbox, then refresh below to activate your profile.
          </p>
          <div className="flex flex-wrap gap-2 justify-center">
            <button
              type="button"
              onClick={() => void refreshAuthVerification()}
              className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-5 py-2.5 rounded-2xl text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> I Verified My Email
            </button>
            <button
              type="button"
              onClick={() => void resendVerificationEmail()}
              className="bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] font-bold px-5 py-2.5 rounded-2xl text-xs"
            >
              Resend Email
            </button>
          </div>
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
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const uploaded = await uploadDeviceFile(file);
      setPreviewAvatarUrl(uploaded.url);
      await updateMyProfile({ avatarUrl: uploaded.url });
      setProfileMsg('Profile photo updated.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const uploaded = await uploadDeviceFile(file);
      setPreviewCoverUrl(uploaded.url);
      await updateMyProfile({ coverUrl: uploaded.url });
      setProfileMsg('Cover banner updated.');
    } finally {
      setUploadingCover(false);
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
        },
        avatarUrl: previewAvatarUrl,
        coverUrl: previewCoverUrl,
      });
      setProfileMsg('Profile saved and published.');
      setShowPreviewModal(false);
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

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6 pb-36">
      {/* Summary Header Card */}
      <div className="ios-card overflow-hidden">
        <div
          className="h-32 sm:h-44 bg-gradient-to-r from-[#071B3A] via-[#102D52] to-[#236BCE] relative"
          style={
            previewCoverUrl
              ? {
                  backgroundImage: `linear-gradient(to top, rgba(7,27,58,0.75), rgba(7,27,58,0.2)), url(${previewCoverUrl})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }
              : undefined
          }
        >
          <label className="absolute bottom-3 right-3 bg-white/90 hover:bg-white text-[#071B3A] text-[11px] font-bold px-3 py-1.5 rounded-xl cursor-pointer shadow">
            {uploadingCover ? 'Uploading Cover...' : 'Change Cover'}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCoverChange} className="hidden" />
          </label>
        </div>

        <div className="p-6 md:p-8 -mt-12 flex flex-col sm:flex-row items-center sm:items-end gap-5">
          <div className="relative shrink-0 text-center">
            {previewAvatarUrl ? (
              <img
                src={previewAvatarUrl}
                alt={currentProfile.displayName}
                referrerPolicy="no-referrer"
                className="w-24 h-24 rounded-3xl object-cover ring-4 ring-white shadow-lg bg-white"
              />
            ) : (
              <div className="w-24 h-24 rounded-3xl bg-[#071B3A] text-white font-extrabold text-3xl flex items-center justify-center ring-4 ring-white shadow-lg">
                {currentProfile.displayName.charAt(0).toUpperCase()}
              </div>
            )}
            <label className="mt-2 block text-[11px] font-bold text-[#236BCE] cursor-pointer hover:underline">
              {uploadingAvatar ? 'Uploading...' : 'Change Photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarChange} className="hidden" />
            </label>
          </div>

          <div className="text-center sm:text-left flex-1">
            <h2 className="font-display text-2xl font-extrabold text-[#071B3A] flex items-center justify-center sm:justify-start gap-1.5">
              {currentProfile.displayName}
              {currentProfile.verified && <CheckCircle2 className="w-5 h-5 text-[#236BCE]" />}
            </h2>
            <p className="text-xs text-[#5A6B82] mt-1">
              {firebaseUser.email} · {isAdmin ? 'Administrator' : currentProfile.role}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs">
              <button
                type="button"
                onClick={() => void openFollowList('followers')}
                className="font-bold text-[#071B3A] hover:text-[#236BCE] tabular-nums inline-flex items-center gap-1"
              >
                <Users className="w-3.5 h-3.5 text-[#236BCE]" />
                {(currentProfile.followersCount || 0).toLocaleString()} Followers
              </button>
              <button
                type="button"
                onClick={() => void openFollowList('following')}
                className="font-bold text-[#071B3A] hover:text-[#236BCE] tabular-nums"
              >
                {(currentProfile.followingCount || 0).toLocaleString()} Following
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2">
              {(['listener', 'artist', 'creator'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => updateMyAccountRole(r)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize transition-colors ${
                    currentProfile.role === r ? 'bg-[#071B3A] text-white' : 'bg-[#F5F7FA] text-[#5A6B82] hover:text-[#071B3A]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Studio Quick Action Bar */}
      <div className="ios-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-sm text-[#071B3A]">
            {currentProfile.role === 'artist' || currentProfile.role === 'creator'
              ? 'Artist & Creator Publishing Studio'
              : 'Upload Music & Videos on Zedvevo'}
          </h3>
          <p className="text-xs text-[#5A6B82] mt-0.5">
            Upload songs with automatic Zedvevo audio jingle branding or music videos for K12 ZMW per upload via Mobile Money.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('artist_dashboard')}
          className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-5 py-2.5 rounded-xl text-xs inline-flex items-center gap-1.5 shrink-0"
        >
          <Upload className="w-3.5 h-3.5" /> Open Artist Studio
        </button>
      </div>

      {/* Profile Editing with Live Preview */}
      <form onSubmit={handleSaveProfile} className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8EEF6] pb-3">
          <div>
            <h3 className="font-display font-extrabold text-base text-[#071B3A]">Edit Public Profile</h3>
            <p className="text-xs text-[#5A6B82]">Preview changes before publishing them to your artist/creator page.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowPreviewModal(true)}
            className="bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] font-bold text-xs px-4 py-2 rounded-xl inline-flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5 text-[#236BCE]" /> Preview Profile
          </button>
        </div>

        {profileMsg && (
          <p className="text-xs font-semibold text-[#071B3A] bg-[#EDF3FC] border border-[#236BCE]/30 rounded-xl px-4 py-2.5">
            {profileMsg}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">Display / Artist Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">Username Handle</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. yomapsmusic"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">Country</label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Zambia"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">City</label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Lusaka"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">Primary Genre / Niche</label>
            <input
              type="text"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              placeholder="Afropop, Hip-Hop, Gospel..."
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">Display Location</label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Lusaka, Zambia"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">Booking / Contact Email</label>
            <input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="bookings@artist.com"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-[#071B3A] block mb-1">Booking / Contact Phone</label>
            <input
              type="text"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+260..."
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-[#071B3A] block mb-1">Bio</label>
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={3}
            placeholder="Tell listeners about your sound and journey..."
            className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="Website URL"
            className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={instagram}
            onChange={(e) => setInstagram(e.target.value)}
            placeholder="Instagram handle"
            className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={tiktok}
            onChange={(e) => setTiktok(e.target.value)}
            placeholder="TikTok handle"
            className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={facebook}
            onChange={(e) => setFacebook(e.target.value)}
            placeholder="Facebook page"
            className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="submit"
            disabled={savingProfile}
            className="bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-50 text-white font-bold px-6 py-2.5 rounded-2xl text-xs"
          >
            {savingProfile ? 'Saving...' : 'Save Profile Changes'}
          </button>
        </div>
      </form>

      {/* Secure Account Email & Password Security */}
      <form onSubmit={handleEmailChange} className="ios-card p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#236BCE]" />
            <h3 className="font-display font-extrabold text-base text-[#071B3A]">Account Security</h3>
          </div>
          {isPasswordProvider && (
            <button
              type="button"
              onClick={() => void handlePasswordReset()}
              className="bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] font-bold px-3.5 py-2 rounded-xl text-xs inline-flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#236BCE]" /> Send Password Reset Email
            </button>
          )}
        </div>

        <p className="text-xs text-[#5A6B82]">
          Current sign-in email: <strong className="text-[#071B3A]">{firebaseUser.email}</strong>
          {' · '}
          <span className={firebaseUser.emailVerified ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
            {firebaseUser.emailVerified ? 'Verified' : 'Pending Verification'}
          </span>
        </p>

        {resetMsg && (
          <p className="text-xs font-semibold text-[#071B3A] bg-[#EDF3FC] border border-[#236BCE]/30 rounded-xl px-4 py-2.5">
            {resetMsg}
          </p>
        )}

        {emailMsg && (
          <p className="text-xs font-semibold text-[#071B3A] bg-[#EDF3FC] border border-[#236BCE]/30 rounded-xl px-4 py-2.5">
            {emailMsg}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5">
            <Mail className="w-4 h-4 text-[#5A6B82]" />
            <input
              type="email"
              required
              value={newAuthEmail}
              onChange={(e) => setNewAuthEmail(e.target.value)}
              placeholder="New verified email address..."
              className="w-full bg-transparent text-sm text-[#142238] focus:outline-none"
            />
          </div>
          {isPasswordProvider && (
            <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5">
              <KeyRound className="w-4 h-4 text-[#5A6B82]" />
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password (required)..."
                className="w-full bg-transparent text-sm text-[#142238] focus:outline-none"
              />
            </div>
          )}
        </div>
        <button
          type="submit"
          disabled={emailLoading}
          className="bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-xl text-xs"
        >
          {emailLoading ? 'Verifying...' : 'Send Verification & Update Email'}
        </button>
      </form>

      {/* Followers / Following Modal */}
      {followModalType && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ios-sheet max-w-md w-full p-5 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E8EEF6] pb-3">
              <h4 className="font-display font-bold text-base text-[#071B3A] capitalize">
                {followModalType} ({followModalList.length})
              </h4>
              <button
                type="button"
                onClick={() => setFollowModalType(null)}
                className="w-8 h-8 rounded-full bg-[#F5F7FA] flex items-center justify-center text-[#5A6B82]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingFollowList ? (
              <p className="text-xs text-[#5A6B82] py-6 text-center">Loading...</p>
            ) : followModalList.length === 0 ? (
              <p className="text-xs text-[#5A6B82] py-6 text-center">
                {followModalType === 'followers' ? 'No followers yet.' : 'You are not following anyone yet.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {followModalList.map((person) => {
                  const isFollowing = followedArtistIds.has(person.uid);
                  return (
                    <div key={person.uid} className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-[#F5F7FA]">
                      <div className="flex items-center gap-3 min-w-0">
                        {person.avatarUrl ? (
                          <img
                            src={person.avatarUrl}
                            alt={person.displayName}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#071B3A] text-white font-bold flex items-center justify-center shrink-0">
                            {person.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#071B3A] truncate">{person.displayName}</p>
                          <p className="text-[11px] text-[#5A6B82] capitalize truncate">{person.role}</p>
                        </div>
                      </div>
                      {person.uid !== currentProfile.uid && (
                        <button
                          type="button"
                          onClick={() => void toggleFollowArtist(person.uid)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 ${
                            isFollowing ? 'bg-white border border-[#DCE6F2] text-[#071B3A]' : 'bg-[#071B3A] text-white'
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
        <div className="fixed inset-0 z-50 bg-[#071B3A]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ios-sheet max-w-lg w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E8EEF6]">
              <h4 className="font-display font-bold text-sm text-[#071B3A]">Profile Preview</h4>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="w-8 h-8 rounded-full bg-[#F5F7FA] flex items-center justify-center text-[#5A6B82]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="h-32 bg-gradient-to-r from-[#071B3A] to-[#236BCE]"
              style={
                previewCoverUrl
                  ? {
                      backgroundImage: `url(${previewCoverUrl})`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }
                  : undefined
              }
            />
            <div className="px-6 pb-6 -mt-10 space-y-3">
              <div className="flex items-end gap-3">
                {previewAvatarUrl ? (
                  <img
                    src={previewAvatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-2xl object-cover ring-4 ring-white shadow-lg bg-white"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-[#071B3A] text-white font-bold text-2xl flex items-center justify-center ring-4 ring-white shadow-lg">
                    {(displayName || 'Z').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="pb-1">
                  <h3 className="font-display font-extrabold text-lg text-[#071B3A]">
                    {displayName || currentProfile.displayName}
                  </h3>
                  {username && <p className="text-xs font-semibold text-[#236BCE]">@{username.replace(/^@/, '')}</p>}
                </div>
              </div>

              <div className="text-xs text-[#5A6B82] flex flex-wrap gap-3">
                {genre && <span>{genre}</span>}
                {(location || city || country) && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#236BCE]" />
                    {location || [city, country].filter(Boolean).join(', ')}
                  </span>
                )}
              </div>

              <p className="text-xs text-[#142238] bg-[#F5F7FA] p-3.5 rounded-2xl">
                {bio || 'No biography written yet.'}
              </p>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPreviewModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#F5F7FA] text-[#071B3A] text-xs font-bold"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={() => void handleSaveProfile()}
                  className="px-5 py-2 rounded-xl bg-[#236BCE] text-white text-xs font-bold"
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
