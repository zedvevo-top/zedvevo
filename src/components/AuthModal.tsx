import React, { useState, useEffect } from 'react';
import {
  X,
  Mail,
  Lock,
  User as UserIcon,
  Crown,
  Headphones,
  CheckCircle2,
  Upload,
  AlertCircle,
  ArrowLeft,
  Video,
  Building2,
  Sparkles,
  Globe,
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { AccountRole } from '../types';
import {
  AFRICAN_AND_GLOBAL_COUNTRIES,
  ZAMBIA_COUNTRY,
  fetchDetectedCountryInfo,
  findCountryInfo,
  isZambiaCountry,
} from '../utils/africanCountries';

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    authModalMode,
    closeAuthModal,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    adminSettings,
  } = useZedvevo();

  const [tab, setTab] = useState<'login' | 'register' | 'reset'>('login');
  const [role, setRole] = useState<AccountRole>('listener');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Artist / Creator Onboarding Fields
  const [artistName, setArtistName] = useState('');
  const [genre, setGenre] = useState('Afropop / Zed Beats');
  const [countryCode, setCountryCode] = useState<string>(ZAMBIA_COUNTRY.code);
  const [country, setCountry] = useState(ZAMBIA_COUNTRY.name);
  const [detectedOnce, setDetectedOnce] = useState(false);
  const [city, setCity] = useState('');
  const [bio, setBio] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (isAuthModalOpen) {
      setTab(authModalMode === 'register' ? 'register' : 'login');
      setErrorMsg('');
      setInfoMsg('');
      if (!detectedOnce) {
        setDetectedOnce(true);
        void fetchDetectedCountryInfo().then((info) => {
          setCountryCode(info.code);
          setCountry(info.name);
        });
      }
    }
  }, [isAuthModalOpen, authModalMode, detectedOnce]);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview('');
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  if (!isAuthModalOpen) return null;

  const isCreatorOrProRole =
    role === 'artist' || role === 'creator' || role === 'label' || role === 'influencer';

  const emailTypoSuggestion = (() => {
    const trimmed = email.trim();
    const match = trimmed.match(/^([^@\s]+)@(gmaol|gmal|gmial|gnail|gamil)\.com$/i);
    return match ? `${match[1]}@gmail.com` : '';
  })();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setBusy(true);
    try {
      await signInWithEmail(email.trim(), password);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in. Check your email and password.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!fullName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (isCreatorOrProRole && (!artistName.trim() || !genre.trim() || !country.trim() || !city.trim())) {
      setErrorMsg('Please complete your Stage/Channel/Label Name, Genre/Niche, Country, and City.');
      return;
    }

    setBusy(true);
    try {
      await signUpWithEmail({
        email: email.trim().toLowerCase(),
        password,
        fullName: fullName.trim(),
        role,
        artistName: artistName.trim() || fullName.trim(),
        genre: genre.trim(),
        country: country.trim(),
        city: city.trim(),
        bio: bio.trim(),
        photoFile,
      });
      setErrorMsg('');
      setInfoMsg('');
      setPassword('');
      setConfirmPassword('');
      setPhotoFile(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!email.trim()) {
      setErrorMsg('Enter your account email address.');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordReset(email.trim());
      setInfoMsg(`Password reset email sent to ${email.trim()}. Check your inbox.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setBusy(false);
    }
  };

  const selectedCountry = findCountryInfo(countryCode || country);
  const isZmCountry = isZambiaCountry(selectedCountry.code);
  const brandLogoUrl = (adminSettings.logoUrl || adminSettings.playerLogoUrl || '/assets/zedvevo-logo.svg').trim();

  return (
    <div className="fixed inset-0 z-50 bg-[#071B3A]/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="ios-sheet max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 md:p-7 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between border-b border-[#E8EEF6] pb-3.5 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#071B3A] border border-[#1E3B63] shadow-md flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
              <img
                src={brandLogoUrl}
                alt="Zedvevo"
                className="w-full h-full object-contain"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (!img.dataset.fallback) {
                    img.dataset.fallback = '1';
                    img.src = '/assets/zedvevo-icon-192.png';
                  }
                }}
              />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#236BCE]">Zedvevo Account</p>
              <h2 className="font-display text-xl font-extrabold text-[#071B3A] leading-tight">
                {tab === 'login'
                  ? 'Sign In to Zedvevo'
                  : tab === 'register'
                  ? 'Create Zedvevo Account'
                  : 'Reset Your Password'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-[#F5F7FA] hover:bg-[#EAF0F8] flex items-center justify-center text-[#5A6B82] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <>
          {tab !== 'reset' && (
              <div className="grid grid-cols-2 gap-1.5 bg-[#F5F7FA] p-1 rounded-2xl border border-[#DCE6F2]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className={`py-2 rounded-xl text-xs font-bold transition-colors ${
                    tab === 'login' ? 'bg-[#071B3A] text-white' : 'text-[#5A6B82] hover:text-[#071B3A]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className={`py-2 rounded-xl text-xs font-bold transition-colors ${
                    tab === 'register' ? 'bg-[#071B3A] text-white' : 'text-[#5A6B82] hover:text-[#071B3A]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>{errorMsg}</span>
                </div>
                {tab === 'login' && email.trim().includes('@') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const targetEmail = emailTypoSuggestion || email.trim();
                      setBusy(true);
                      setErrorMsg('');
                      try {
                        await sendPasswordReset(targetEmail);
                        if (emailTypoSuggestion) setEmail(emailTypoSuggestion);
                        setInfoMsg(
                          `Password setup / reset email sent to ${targetEmail}. Open the link in your inbox or spam folder to set your password, then sign in with Email & Password.`
                        );
                      } catch (resetErr) {
                        setErrorMsg(resetErr instanceof Error ? resetErr.message : 'Unable to send password setup email.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="text-[11px] font-bold text-[#236BCE] hover:underline block pl-6 text-left"
                  >
                    Send Password Setup / Reset Email to {emailTypoSuggestion || email.trim()}
                  </button>
                )}
              </div>
            )}

            {infoMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-3 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{infoMsg}</span>
              </div>
            )}

            {tab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#071B3A] mb-1">Email Address</label>
                  <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5">
                    <Mail className="w-4 h-4 text-[#5A6B82] shrink-0" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full bg-transparent text-sm text-[#142238] focus:outline-none"
                    />
                  </div>
                  {emailTypoSuggestion && (
                    <button
                      type="button"
                      onClick={() => setEmail(emailTypoSuggestion)}
                      className="mt-1.5 text-[11px] font-bold text-[#236BCE] hover:underline block text-left"
                    >
                      Did you mean {emailTypoSuggestion}? Tap to fix
                    </button>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#071B3A]">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('reset');
                        setErrorMsg('');
                        setInfoMsg('');
                      }}
                      className="text-[11px] font-bold text-[#236BCE] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5">
                    <Lock className="w-4 h-4 text-[#5A6B82] shrink-0" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full bg-transparent text-sm text-[#142238] focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold py-3 rounded-2xl text-xs"
                >
                  {busy ? 'Signing In...' : 'Sign In with Email'}
                </button>

                <div className="pt-2 border-t border-[#E8EEF6] text-center space-y-1">
                  <p className="text-[11px] text-[#5A6B82]">
                    Need to set a password for an existing email account?
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const targetEmail = emailTypoSuggestion || email.trim();
                      if (!targetEmail.includes('@')) {
                        setTab('reset');
                        setErrorMsg('');
                        setInfoMsg('');
                        return;
                      }
                      setBusy(true);
                      setErrorMsg('');
                      try {
                        await sendPasswordReset(targetEmail);
                        if (emailTypoSuggestion) setEmail(emailTypoSuggestion);
                        setInfoMsg(`Password setup / reset email sent to ${targetEmail}. Open the link in your inbox or spam folder to set your password.`);
                      } catch (resetErr) {
                        setErrorMsg(resetErr instanceof Error ? resetErr.message : 'Unable to send password reset email.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
                  >
                    Set / Reset Email Password
                  </button>
                </div>
              </form>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                {adminSettings.allowRegistrations === false && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" />
                    New account registrations are temporarily paused.
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-[#071B3A] mb-1.5">
                    Select Account Type
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'listener' as AccountRole,
                          label: 'Music Listener / Fan',
                          desc: 'Stream, follow, like & playlists',
                          icon: Headphones,
                        },
                        {
                          id: 'artist' as AccountRole,
                          label: 'Artist',
                          desc: 'Music releases & stream stats',
                          icon: Crown,
                        },
                        {
                          id: 'creator' as AccountRole,
                          label: 'Content Creator',
                          desc: 'Video & photo publishing tools',
                          icon: Video,
                        },
                        {
                          id: 'label' as AccountRole,
                          label: 'Record Label',
                          desc: 'Artist roster & label management',
                          icon: Building2,
                        },
                        {
                          id: 'influencer' as AccountRole,
                          label: 'Influencer',
                          desc: 'Social reels, promos & audience',
                          icon: Sparkles,
                        },
                      ]
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const selected = role === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setRole(opt.id)}
                          className={`p-3 rounded-2xl border text-left transition-all flex items-center gap-2.5 ${
                            selected
                              ? 'border-[#236BCE] bg-[#EDF3FC] text-[#071B3A] ring-1 ring-[#236BCE]/30'
                              : 'border-[#DCE6F2] bg-white text-[#5A6B82] hover:border-[#236BCE]/40'
                          }`}
                        >
                          <Icon className="w-4 h-4 text-[#236BCE] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#071B3A] truncate">{opt.label}</p>
                            <p className="text-[10px] text-[#5A6B82] truncate">{opt.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#071B3A] mb-1">Full Name</label>
                    <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2">
                      <UserIcon className="w-4 h-4 text-[#5A6B82] shrink-0" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Your full name"
                        className="w-full bg-transparent text-sm text-[#142238] focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#071B3A] mb-1">Email Address</label>
                    <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2">
                      <Mail className="w-4 h-4 text-[#5A6B82] shrink-0" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full bg-transparent text-sm text-[#142238] focus:outline-none"
                      />
                    </div>
                    {emailTypoSuggestion && (
                      <button
                        type="button"
                        onClick={() => setEmail(emailTypoSuggestion)}
                        className="mt-1 text-[11px] font-bold text-[#236BCE] hover:underline block text-left"
                      >
                        Did you mean {emailTypoSuggestion}? Tap to fix
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#071B3A] mb-1">Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#071B3A] mb-1">Confirm Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-sm text-[#142238] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#071B3A] mb-1">
                    Country &amp; Local Currency *
                  </label>
                  <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2">
                    <Globe className="w-4 h-4 text-[#236BCE] shrink-0" />
                    <select
                      required
                      value={selectedCountry.code}
                      onChange={(e) => {
                        const info = findCountryInfo(e.target.value);
                        setCountryCode(info.code);
                        setCountry(info.name);
                      }}
                      className="w-full bg-transparent text-sm text-[#142238] font-medium focus:outline-none"
                    >
                      <optgroup label="African Countries">
                        {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'africa').map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name} ({c.currency} · {c.symbol})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="International">
                        {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'international').map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name} ({c.currency} · {c.symbol})
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                  <p className="mt-1 text-[11px] text-[#5A6B82]">
                    Currency: <span className="font-bold text-[#071B3A]">{selectedCountry.currency}</span> · Payments:{' '}
                    <span className="font-bold text-[#236BCE]">
                      {isZmCountry ? 'Mobile Money & Visa/Mastercard' : 'Visa / Mastercard'}
                    </span>
                  </p>
                </div>

                {isCreatorOrProRole && (
                  <div className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-4 space-y-3">
                    <p className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                      <Crown className="w-3.5 h-3.5 text-[#236BCE]" />{' '}
                      {role === 'label'
                        ? 'Record Label Profile Setup'
                        : role === 'influencer'
                          ? 'Influencer Profile Setup'
                          : role === 'creator'
                            ? 'Content Creator Profile Setup'
                            : 'Artist Profile Setup'}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-[#071B3A] mb-1">
                          {role === 'label'
                            ? 'Record Label Name *'
                            : role === 'influencer'
                              ? 'Influencer / Brand Name *'
                              : role === 'creator'
                                ? 'Creator / Channel Name *'
                                : 'Artist / Stage Name *'}
                        </label>
                        <input
                          type="text"
                          required={isCreatorOrProRole}
                          value={artistName}
                          onChange={(e) => setArtistName(e.target.value)}
                          placeholder={role === 'label' ? 'Label imprint name' : 'Public name'}
                          className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[#071B3A] mb-1">Primary Genre / Niche *</label>
                        <input
                          type="text"
                          required={isCreatorOrProRole}
                          value={genre}
                          onChange={(e) => setGenre(e.target.value)}
                          placeholder="Afropop, Hip-Hop, Comedy, Lifestyle..."
                          className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-[#071B3A] mb-1">City *</label>
                        <input
                          type="text"
                          required={isCreatorOrProRole}
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder={isZmCountry ? 'Lusaka, Kitwe, Ndola...' : 'Enter your city...'}
                          className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#071B3A] mb-1">Short Bio</label>
                      <textarea
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        rows={2}
                        placeholder="Describe your music and creative background..."
                        className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238] resize-none"
                      />
                    </div>

                    <div className="flex items-center gap-3">
                      {photoPreview && (
                        <img
                          src={photoPreview}
                          alt="Profile preview"
                          className="w-11 h-11 rounded-xl object-cover ring-2 ring-[#236BCE]/30 shrink-0"
                        />
                      )}
                      <label className="flex-1 bg-white border border-dashed border-[#DCE6F2] hover:border-[#236BCE] rounded-xl px-3 py-2 text-xs font-bold text-[#071B3A] cursor-pointer flex items-center justify-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 text-[#236BCE]" />
                        {photoFile ? photoFile.name : 'Upload Profile Photo (Optional)'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            if (f && !f.type.startsWith('image/')) {
                              setErrorMsg('Please select a valid image file (JPG, PNG, or WebP) for your photo.');
                              return;
                            }
                            if (f && f.size > 15 * 1024 * 1024) {
                              setErrorMsg('Profile photo must be 15 MB or smaller.');
                              return;
                            }
                            setErrorMsg('');
                            setPhotoFile(f);
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || adminSettings.allowRegistrations === false}
                  className="w-full bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold py-3 rounded-2xl text-xs"
                >
                  {busy ? 'Creating Account...' : 'Create Account'}
                </button>
              </form>
            )}

            {tab === 'reset' && (
              <form onSubmit={handlePasswordReset} className="space-y-3.5">
                <p className="text-xs text-[#5A6B82]">
                  Enter your registered email address and we will send a password reset link.
                </p>
                <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5">
                  <Mail className="w-4 h-4 text-[#5A6B82] shrink-0" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-transparent text-sm text-[#142238] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold py-3 rounded-2xl text-xs"
                >
                  {busy ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('login')}
                  className="w-full text-xs font-bold text-[#236BCE] inline-flex items-center justify-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </button>
              </form>
            )}
        </>
      </div>
    </div>
  );
};
