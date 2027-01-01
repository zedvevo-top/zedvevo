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
  Loader2,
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
    authModalError,
    clearAuthModalError,
    closeAuthModal,
    signInWithEmail,
    signInWithGoogle,
    completeGoogleOnboarding,
    signUpWithEmail,
    sendPasswordReset,
    resetPasswordFromRecovery,
    adminSettings,
    firebaseUser,
    currentProfile,
  } = useZedvevo();

  const [tab, setTab] = useState<'login' | 'register' | 'reset' | 'recovery' | 'google_onboarding'>('login');
  const [recoveryDone, setRecoveryDone] = useState(false);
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
    if (!isAuthModalOpen) {
      setErrorMsg('');
      setInfoMsg('');
      setRecoveryDone(false);
      return;
    }
    setTab(
      authModalMode === 'google_onboarding'
        ? 'google_onboarding'
        : authModalMode === 'recovery'
        ? 'recovery'
        : authModalMode === 'register'
        ? 'register'
        : 'login'
    );
    if (!detectedOnce) {
      setDetectedOnce(true);
      void fetchDetectedCountryInfo().then((info) => {
        setCountryCode(info.code);
        setCountry(info.name);
      });
    }
  }, [isAuthModalOpen, authModalMode, detectedOnce]);

  useEffect(() => {
    if (isAuthModalOpen && authModalMode === 'google_onboarding') {
      const initialName = currentProfile?.displayName || firebaseUser?.displayName || '';
      if (initialName) {
        setFullName((prev) => prev || initialName);
        setArtistName((prev) => prev || initialName);
      }
    }
  }, [isAuthModalOpen, authModalMode, currentProfile?.displayName, firebaseUser?.displayName]);

  useEffect(() => {
    if (isAuthModalOpen && authModalError) {
      setErrorMsg(authModalError);
      setInfoMsg('');
      clearAuthModalError();
    }
  }, [isAuthModalOpen, authModalError]);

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

  const handleGoogleLogin = async (fromRegisterTab = false) => {
    setErrorMsg('');
    setInfoMsg('');
    setBusy(true);
    try {
      await signInWithGoogle(
        fromRegisterTab
          ? {
              role,
              fullName: fullName.trim() || undefined,
              artistName: artistName.trim() || fullName.trim() || undefined,
              genre: genre.trim() || undefined,
              country: country.trim() || undefined,
              city: city.trim() || undefined,
              bio: bio.trim() || undefined,
            }
          : undefined
      );
      setInfoMsg('Connecting to Google sign-in...');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.toLowerCase().includes('redirecting')) {
        setInfoMsg('Connecting to Google sign-in...');
      } else {
        setErrorMsg(msg || 'Unable to sign in with Google. Please use email & password or check Supabase Auth settings.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (isCreatorOrProRole && !(artistName.trim() || fullName.trim() || firebaseUser?.displayName)) {
      setErrorMsg('Please enter your Stage, Channel, or Label Name.');
      return;
    }
    setBusy(true);
    try {
      await completeGoogleOnboarding({
        role,
        displayName: fullName.trim() || firebaseUser?.displayName || undefined,
        artistName: artistName.trim() || fullName.trim() || firebaseUser?.displayName || undefined,
        genre: genre.trim() || undefined,
        country: country.trim() || undefined,
        city: city.trim() || undefined,
        bio: bio.trim() || undefined,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save your account setup.');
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
      setInfoMsg(`Password reset email sent to ${email.trim()}. Check your inbox and spam folder.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (password.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await resetPasswordFromRecovery(password);
      setPassword('');
      setConfirmPassword('');
      setRecoveryDone(true);
      setInfoMsg('Your password has been updated successfully. You are now signed in.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update your password.');
    } finally {
      setBusy(false);
    }
  };

  const selectedCountry = findCountryInfo(countryCode || country);
  const isZmCountry = isZambiaCountry(selectedCountry.code);
  const brandLogoUrl = (adminSettings.logoUrl || adminSettings.playerLogoUrl || '/assets/zedvevo-logo.svg').trim();

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="ios-sheet max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 md:p-7 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between border-b border-white/10 pb-3.5 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#05050A] border border-white/15 shadow-md flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
              <img
                src={brandLogoUrl}
                alt="Zedvevo"
                className="w-full h-full object-contain"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (!img.dataset.fallback) {
                    img.dataset.fallback = '1';
                    img.src = '/assets/zedvevo-icon.svg';
                  }
                }}
              />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8F900]">Zedvevo Account</p>
              <h2 className="font-display text-xl font-extrabold text-white leading-tight">
                {tab === 'login'
                  ? 'Sign In to Zedvevo'
                  : tab === 'register'
                  ? 'Create Zedvevo Account'
                  : tab === 'google_onboarding'
                  ? 'Choose Your Account Type'
                  : tab === 'recovery'
                  ? 'Set a New Password'
                  : 'Reset Your Password'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (tab === 'google_onboarding' && firebaseUser) {
                setBusy(true);
                void completeGoogleOnboarding({
                  role: 'listener',
                  displayName: fullName.trim() || firebaseUser.displayName || undefined,
                })
                  .catch((err) => {
                    setErrorMsg(
                      err instanceof Error
                        ? err.message
                        : 'Unable to save your account. Please try again.'
                    );
                  })
                  .finally(() => setBusy(false));
                return;
              }
              closeAuthModal();
            }}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-[#181826] hover:bg-white/15 disabled:opacity-60 flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <>
          {tab !== 'reset' && tab !== 'recovery' && tab !== 'google_onboarding' && (
              <div className="grid grid-cols-2 gap-1.5 bg-[#0A0A12] p-1 rounded-2xl border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className={`py-2 rounded-xl text-xs font-bold transition-colors ${
                    tab === 'login' ? 'zed-btn-icon text-white' : 'text-zinc-400 hover:text-white'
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
                    tab === 'register' ? 'zed-btn-icon text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="bg-amber-500/15 border border-amber-400/35 text-amber-200 rounded-xl p-3 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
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
                    className="text-[11px] font-bold text-[#C8F900] hover:underline block pl-6 text-left"
                  >
                    Send Password Setup / Reset Email to {emailTypoSuggestion || email.trim()}
                  </button>
                )}
              </div>
            )}

            {infoMsg && (
              <div className="bg-[#C8F900]/15 border border-[#C8F900]/40 text-[#E8FF8A] rounded-xl p-3 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#C8F900]" />
                <span>{infoMsg}</span>
              </div>
            )}

            {tab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">Email Address</label>
                  <div className="flex items-center gap-2 bg-[#181826] border border-white/10 focus-within:border-[#C8F900] rounded-xl px-3.5 py-2.5">
                    <Mail className="w-4 h-4 text-zinc-400 shrink-0" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                  {emailTypoSuggestion && (
                    <button
                      type="button"
                      onClick={() => setEmail(emailTypoSuggestion)}
                      className="mt-1.5 text-[11px] font-bold text-[#C8F900] hover:underline block text-left"
                    >
                      Did you mean {emailTypoSuggestion}? Tap to fix
                    </button>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-zinc-200">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('reset');
                        setErrorMsg('');
                        setInfoMsg('');
                      }}
                      className="text-[11px] font-bold text-[#C8F900] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="flex items-center gap-2 bg-[#181826] border border-white/10 focus-within:border-[#C8F900] rounded-xl px-3.5 py-2.5">
                    <Lock className="w-4 h-4 text-zinc-400 shrink-0" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3 rounded-2xl text-xs"
                >
                  {busy ? 'Signing In...' : 'Sign In with Email'}
                </button>

                <div className="relative flex py-1 items-center">
                  <div className="flex-grow border-t border-white/10"></div>
                  <span className="flex-shrink mx-3 text-[10px] font-bold text-zinc-400 uppercase tracking-widest">or continue with</span>
                  <div className="flex-grow border-t border-white/10"></div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogleLogin(false)}
                  className="w-full flex items-center justify-center gap-2.5 bg-white hover:bg-zinc-100 text-zinc-900 active:scale-[0.98] font-bold py-3 px-4 rounded-2xl text-xs transition-all shadow-md disabled:opacity-60 cursor-pointer"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin text-zinc-700" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.03 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                      />
                    </svg>
                  )}
                  <span>{busy ? 'Connecting to Google...' : 'Sign In with Google'}</span>
                </button>

                <div className="pt-2 border-t border-white/10 text-center space-y-1">
                  <p className="text-[11px] text-zinc-400">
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
                    className="text-xs font-bold text-[#C8F900] hover:underline"
                  >
                    Set / Reset Email Password
                  </button>
                </div>
              </form>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                {adminSettings.allowRegistrations === false && (
                  <div className="bg-amber-500/15 border border-amber-400/35 text-amber-200 rounded-xl p-3 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-300" />
                    New account registrations are temporarily paused.
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1.5">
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
                              ? 'border-[#C8F900] bg-[#C8F900]/12 text-white ring-1 ring-[#C8F900]/40'
                              : 'border-white/10 bg-[#181826] text-zinc-300 hover:border-white/25'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-[#C8F900]' : 'text-[#D946EF]'}`} />
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-white truncate">{opt.label}</p>
                            <p className="text-[10px] text-zinc-400 truncate">{opt.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Full Name</label>
                    <div className="flex items-center gap-2 bg-[#181826] border border-white/10 focus-within:border-[#C8F900] rounded-xl px-3 py-2">
                      <UserIcon className="w-4 h-4 text-zinc-400 shrink-0" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Your full name"
                        className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Email Address</label>
                    <div className="flex items-center gap-2 bg-[#181826] border border-white/10 focus-within:border-[#C8F900] rounded-xl px-3 py-2">
                      <Mail className="w-4 h-4 text-zinc-400 shrink-0" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                      />
                    </div>
                    {emailTypoSuggestion && (
                      <button
                        type="button"
                        onClick={() => setEmail(emailTypoSuggestion)}
                        className="mt-1 text-[11px] font-bold text-[#C8F900] hover:underline block text-left"
                      >
                        Did you mean {emailTypoSuggestion}? Tap to fix
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full bg-[#181826] border border-white/10 focus:border-[#C8F900] rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Confirm Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className="w-full bg-[#181826] border border-white/10 focus:border-[#C8F900] rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">
                    Country &amp; Local Currency *
                  </label>
                  <div className="flex items-center gap-2 bg-[#181826] border border-white/10 rounded-xl px-3 py-2">
                    <Globe className="w-4 h-4 text-[#C8F900] shrink-0" />
                    <select
                      required
                      value={selectedCountry.code}
                      onChange={(e) => {
                        const info = findCountryInfo(e.target.value);
                        setCountryCode(info.code);
                        setCountry(info.name);
                      }}
                      className="w-full bg-[#181826] text-sm text-white font-medium focus:outline-none"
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
                  <p className="mt-1 text-[11px] text-zinc-400">
                    Currency: <span className="font-bold text-white">{selectedCountry.currency}</span> · Payments:{' '}
                    <span className="font-bold text-[#C8F900]">
                      Mobile Money &amp; Visa/Mastercard
                    </span>
                  </p>
                </div>

                {isCreatorOrProRole && (
                  <div className="bg-[#181826] border border-white/10 rounded-2xl p-4 space-y-3">
                    <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                      <Crown className="w-3.5 h-3.5 text-[#C8F900]" />{' '}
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
                        <label className="block text-[11px] font-bold text-zinc-300 mb-1">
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
                          className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-300 mb-1">Primary Genre / Niche *</label>
                        <input
                          type="text"
                          required={isCreatorOrProRole}
                          value={genre}
                          onChange={(e) => setGenre(e.target.value)}
                          placeholder="Afropop, Hip-Hop, Comedy, Lifestyle..."
                          className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-zinc-300 mb-1">City *</label>
                        <input
                          type="text"
                          required={isCreatorOrProRole}
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder={isZmCountry ? 'Lusaka, Kitwe, Ndola...' : 'Enter your city...'}
                          className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-zinc-300 mb-1">Short Bio</label>
                      <textarea
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        rows={2}
                        placeholder="Describe your music and creative background..."
                        className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 resize-none"
                      />
                    </div>

                    <div className="flex items-center gap-3">
                      {photoPreview && (
                        <img
                          src={photoPreview}
                          alt="Profile preview"
                          className="w-11 h-11 rounded-xl object-cover ring-2 ring-[#C8F900]/45 shrink-0"
                        />
                      )}
                      <label className="flex-1 bg-[#0E0E17] border border-dashed border-white/20 hover:border-[#C8F900] rounded-xl px-3 py-2 text-xs font-bold text-white cursor-pointer flex items-center justify-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 text-[#C8F900]" />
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
                  className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3 rounded-2xl text-xs"
                >
                  {busy ? 'Creating Account...' : 'Create Account'}
                </button>

                <div className="relative flex py-1 items-center">
                  <div className="flex-grow border-t border-white/10"></div>
                  <span className="flex-shrink mx-3 text-[10px] font-bold text-zinc-400 uppercase tracking-widest">or</span>
                  <div className="flex-grow border-t border-white/10"></div>
                </div>

                <button
                  type="button"
                  disabled={busy || adminSettings.allowRegistrations === false}
                  onClick={() => void handleGoogleLogin(true)}
                  className="w-full flex items-center justify-center gap-2.5 bg-white hover:bg-zinc-100 text-zinc-900 active:scale-[0.98] font-bold py-3 px-4 rounded-2xl text-xs transition-all shadow-md disabled:opacity-60 cursor-pointer"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin text-zinc-700" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.03 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                      />
                    </svg>
                  )}
                  <span>{busy ? 'Connecting to Google...' : 'Sign Up with Google'}</span>
                </button>
              </form>
            )}

            {tab === 'reset' && (
              <form onSubmit={handlePasswordReset} className="space-y-3.5">
                <p className="text-xs text-zinc-400">
                  Enter your registered email address and we will send a password reset link.
                </p>
                <div className="flex items-center gap-2 bg-[#181826] border border-white/10 focus-within:border-[#C8F900] rounded-xl px-3.5 py-2.5">
                  <Mail className="w-4 h-4 text-zinc-400 shrink-0" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3 rounded-2xl text-xs"
                >
                  {busy ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('login')}
                  className="w-full text-xs font-bold text-[#C8F900] inline-flex items-center justify-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </button>
              </form>
            )}

            {tab === 'recovery' && (
              recoveryDone ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={closeAuthModal}
                    className="w-full zed-btn-icon font-extrabold py-3 rounded-2xl text-xs"
                  >
                    Continue to Zedvevo
                  </button>
                </div>
              ) : (
                <form onSubmit={handleCompleteRecovery} className="space-y-3.5">
                  <p className="text-xs text-zinc-400">
                    Enter a new password for your Zedvevo account (minimum 6 characters).
                  </p>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">New Password</label>
                    <div className="flex items-center gap-2 bg-[#181826] border border-white/10 focus-within:border-[#C8F900] rounded-xl px-3.5 py-2.5">
                      <Lock className="w-4 h-4 text-zinc-400 shrink-0" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-200 mb-1">Confirm New Password</label>
                    <div className="flex items-center gap-2 bg-[#181826] border border-white/10 focus-within:border-[#C8F900] rounded-xl px-3.5 py-2.5">
                      <Lock className="w-4 h-4 text-zinc-400 shrink-0" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat new password"
                        className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3 rounded-2xl text-xs"
                  >
                    {busy ? 'Updating Password...' : 'Save New Password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('reset');
                      setErrorMsg('');
                      setInfoMsg('');
                    }}
                    className="w-full text-xs font-bold text-[#C8F900] hover:underline"
                  >
                    Request a new reset link instead
                  </button>
                </form>
              )
            )}

            {tab === 'google_onboarding' && (
              <form onSubmit={handleGoogleOnboardingSubmit} className="space-y-4">
                <div className="flex items-center gap-3 bg-[#181826] border border-white/10 rounded-2xl p-3">
                  {firebaseUser?.photoURL || currentProfile?.avatarUrl ? (
                    <img
                      src={currentProfile?.avatarUrl || firebaseUser?.photoURL || ''}
                      alt={firebaseUser?.displayName || 'Google account'}
                      className="w-11 h-11 rounded-full object-cover ring-2 ring-[#C8F900]/45 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-[#C8F900]/15 border border-[#C8F900]/35 flex items-center justify-center text-[#C8F900] font-extrabold shrink-0">
                      {(firebaseUser?.displayName || firebaseUser?.email || 'Z').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-white truncate">
                      {firebaseUser?.displayName || currentProfile?.displayName || 'Welcome to Zedvevo'}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {firebaseUser?.email || 'Signed in with Google'}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1.5">
                    How will you use Zedvevo?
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
                              ? 'border-[#C8F900] bg-[#C8F900]/12 text-white ring-1 ring-[#C8F900]/40'
                              : 'border-white/10 bg-[#181826] text-zinc-300 hover:border-white/25'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-[#C8F900]' : 'text-[#D946EF]'}`} />
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-white truncate">{opt.label}</p>
                            <p className="text-[10px] text-zinc-400 truncate">{opt.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {isCreatorOrProRole && (
                  <div className="bg-[#181826] border border-white/10 rounded-2xl p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-300 mb-1">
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
                          required
                          value={artistName}
                          onChange={(e) => setArtistName(e.target.value)}
                          placeholder={firebaseUser?.displayName || 'Your public name'}
                          className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-300 mb-1">Primary Genre / Niche</label>
                        <input
                          type="text"
                          value={genre}
                          onChange={(e) => setGenre(e.target.value)}
                          placeholder="Afropop, Hip-Hop, Comedy..."
                          className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-300 mb-1">Country</label>
                        <select
                          value={selectedCountry.code}
                          onChange={(e) => {
                            const info = findCountryInfo(e.target.value);
                            setCountryCode(info.code);
                            setCountry(info.name);
                          }}
                          className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                        >
                          <optgroup label="African Countries">
                            {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'africa').map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.name}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="International">
                            {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'international').map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.name}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-300 mb-1">City</label>
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder={isZmCountry ? 'Lusaka, Kitwe, Ndola...' : 'Enter your city...'}
                          className="w-full bg-[#0E0E17] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3 rounded-2xl text-xs flex items-center justify-center gap-2"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  {busy
                    ? 'Saving Account...'
                    : isCreatorOrProRole
                      ? `Continue as ${role === 'label' ? 'Record Label' : role.charAt(0).toUpperCase() + role.slice(1)}`
                      : 'Continue as Listener'}
                </button>
              </form>
            )}
        </>
      </div>
    </div>
  );
};
