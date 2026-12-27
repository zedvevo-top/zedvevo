import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Globe,
  HelpCircle,
  Infinity as InfinityIcon,
  Lock,
  Mail,
  Music2,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import type { MobileMoneyNetwork, RouteNoteStatusResponse, RouteNoteTransactionRecord } from '../../types';
import {
  fetchMyRouteNoteStatusApi,
  initiateRouteNotePaymentApi,
  pollRouteNotePaymentStatusApi,
} from '../../services/routenoteService';
import {
  AFRICAN_AND_GLOBAL_COUNTRIES,
  ZAMBIA_COUNTRY,
  fetchDetectedCountryInfo,
  findCountryInfo,
  formatZmwWithLocal,
  isZambiaCountry,
} from '../../utils/africanCountries';

const ROUTENOTE_OFFICIAL_URL = 'https://www.routenote.com/';
const ROUTENOTE_SUPPORT_URL = 'https://support.routenote.com/';

const MOBILE_NETWORKS: Array<{ name: MobileMoneyNetwork; hint: string }> = [
  { name: 'MTN Mobile Money', hint: '096 / 076' },
  { name: 'Airtel Money', hint: '097 / 077' },
  { name: 'Zamtel Money', hint: '095 / 075' },
];

interface RouteNoteDistributionViewProps {
  setActiveTab: (tab: string) => void;
}

const RouteNoteBrandMark: React.FC<{ size?: 'sm' | 'lg' }> = ({ size = 'lg' }) => (
  <div className="inline-flex items-center gap-3">
    <div
      className={`${
        size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-9 h-9 rounded-xl'
      } bg-gradient-to-br from-[#2D7FF9] via-[#1C5EC9] to-[#0E3B8A] border border-white/25 shadow-[0_10px_28px_-10px_rgba(75,146,255,0.7)] flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" className={size === 'lg' ? 'w-7 h-7' : 'w-5 h-5'} fill="none">
        <path
          d="M9 27V11.5C9 10.12 10.12 9 11.5 9H18.5C22.37 9 25.5 11.69 25.5 15C25.5 17.75 23.38 20.06 20.5 20.77L26.5 27H21.2L15.9 21H13.3V27H9Z"
          fill="#FFFFFF"
        />
        <circle cx="25.5" cy="10.5" r="3" fill="#7AB3FF" />
      </svg>
    </div>
    <div>
      <p className={`font-display font-extrabold tracking-tight text-white leading-none ${size === 'lg' ? 'text-2xl' : 'text-lg'}`}>
        Route<span className="text-[#6BA8FF]">Note</span>
      </p>
      <p className="text-[11px] font-semibold text-blue-200/80 mt-0.5">Official External Distribution Partner Portal</p>
    </div>
  </div>
);

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadgeStyle(status: string): string {
  if (status === 'paid' || status === 'admin_grant') return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35';
  if (status === 'pending') return 'bg-amber-500/20 text-amber-200 border-amber-400/35';
  return 'bg-rose-500/20 text-rose-200 border-rose-400/35';
}

function detectZambianNetwork(raw: string): MobileMoneyNetwork | null {
  const digits = raw.replace(/[\s\-().+]/g, '');
  const local = digits.startsWith('260') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  if (/^(96|76)/.test(local)) return 'MTN Mobile Money';
  if (/^(97|77)/.test(local)) return 'Airtel Money';
  if (/^(95|75)/.test(local)) return 'Zamtel Money';
  return null;
}

export const RouteNoteDistributionView: React.FC<RouteNoteDistributionViewProps> = ({ setActiveTab }) => {
  const { firebaseUser, currentProfile, openAuthModal } = useZedvevo();

  const [statusData, setStatusData] = useState<RouteNoteStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Checkout state
  const [countryCode, setCountryCode] = useState<string>(ZAMBIA_COUNTRY.code);
  const [payMode, setPayMode] = useState<'mobile_money' | 'card'>('mobile_money');
  const [network, setNetwork] = useState<MobileMoneyNetwork>('MTN Mobile Money');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [city, setCity] = useState('');

  const [phase, setPhase] = useState<'idle' | 'initiating' | 'polling' | 'paid' | 'failed'>('idle');
  const [activeRef, setActiveRef] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [instructions, setInstructions] = useState('');
  const [paymentMessage, setPaymentMessage] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showTerms, setShowTerms] = useState(false);
  const [manualChecking, setManualChecking] = useState(false);

  const pollStartRef = useRef<number>(0);
  const failCountRef = useRef<number>(0);
  const unlockedRef = useRef<boolean>(false);

  const selectedCountry = findCountryInfo(countryCode);
  const isZm = isZambiaCountry(selectedCountry.code);

  useEffect(() => {
    void fetchDetectedCountryInfo().then((info) => {
      setCountryCode(info.code);
      if (!isZambiaCountry(info.code)) {
        setPayMode('card');
      }
    });
  }, []);

  useEffect(() => {
    if (!isZm && payMode !== 'card') {
      setPayMode('card');
    }
  }, [isZm, payMode]);

  useEffect(() => {
    if (currentProfile?.displayName && !customerName) {
      setCustomerName(currentProfile.displayName);
    }
    if (firebaseUser?.email && !customerEmail) {
      setCustomerEmail(firebaseUser.email);
    }
  }, [currentProfile?.displayName, firebaseUser?.email, customerName, customerEmail]);

  const loadStatus = useCallback(async () => {
    if (!firebaseUser?.uid) {
      setStatusData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchMyRouteNoteStatusApi();
      setStatusData(data);
      if (data.accessGranted) {
        unlockedRef.current = true;
        setPhase('paid');
      } else if (data.pendingTransaction) {
        setActiveRef(data.pendingTransaction.paymentReference);
        setCheckoutUrl(data.pendingTransaction.checkoutUrl || '');
        setInstructions(
          data.pendingTransaction.statusMessage ||
            'Your K150 payment is waiting for confirmation from Lipila.'
        );
        setPhase('polling');
      } else {
        setPhase((prev) => (prev === 'failed' ? 'failed' : 'idle'));
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to verify your RouteNote access status.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Resume checking if redirected back from Lipila card checkout with ?rnRef=...
  useEffect(() => {
    if (typeof window === 'undefined' || !firebaseUser?.uid) return;
    const qs = new URLSearchParams(window.location.search);
    const refParam = qs.get('rnRef');
    if (refParam && !unlockedRef.current) {
      setActiveRef(refParam);
      setPhase('polling');
    }
  }, [firebaseUser?.uid]);

  const verifyReferenceNow = useCallback(
    async (refId: string, manual = false) => {
      if (!refId || unlockedRef.current) return;
      if (manual) setManualChecking(true);
      try {
        const res = await pollRouteNotePaymentStatusApi(refId, manual);
        if (res.status === 'paid' && res.verified) {
          unlockedRef.current = true;
          setPhase('paid');
          setPaymentMessage('Payment verified! Your permanent RouteNote Distribution access is now active.');
          await loadStatus();
          return;
        }
        if (res.status !== 'pending') {
          setPhase('failed');
          setPaymentMessage(res.failureReason || `Payment ${res.status}. No access was unlocked.`);
          await loadStatus();
          return;
        }
        if (res.status === 'pending' && manual) {
          setActiveRef(refId);
          setPhase('polling');
          setInstructions(res.message || 'Your K150 payment is waiting for confirmation from Lipila.');
          setPaymentMessage('');
          await loadStatus();
        }
        if (res.gatewayLookupFailed) {
          failCountRef.current += 1;
        } else {
          failCountRef.current = 0;
        }
        if (pollStartRef.current && Date.now() - pollStartRef.current > 300_000 && !manual) {
          setPaymentMessage('Still awaiting gateway confirmation. Click "Verify Payment Status" once you approve the prompt.');
        }
      } catch (err) {
        if (manual) {
          setPaymentMessage(err instanceof Error ? err.message : 'Could not check payment status right now.');
        }
      } finally {
        if (manual) setManualChecking(false);
      }
    },
    [loadStatus]
  );

  useEffect(() => {
    if (phase !== 'polling' || !activeRef || unlockedRef.current) return;
    pollStartRef.current = Date.now();
    const pollId = window.setInterval(() => {
      void verifyReferenceNow(activeRef, false);
    }, 4000);
    const tickId = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - pollStartRef.current) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, [phase, activeRef, verifyReferenceNow]);

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentMessage('');
    setLoadError('');

    const effectiveMode = isZm ? payMode : 'card';
    if (effectiveMode === 'mobile_money' && !phoneNumber.trim()) {
      setPaymentMessage('Enter your MTN, Airtel, or Zamtel Mobile Money number.');
      return;
    }
    if (effectiveMode === 'card' && (!customerName.trim() || !customerEmail.trim().includes('@'))) {
      setPaymentMessage('Enter your full name and valid email address for Visa / Mastercard checkout.');
      return;
    }

    setPhase('initiating');
    try {
      const detectedNet = effectiveMode === 'mobile_money' ? detectZambianNetwork(phoneNumber) : null;
      const effectiveNetwork = detectedNet || network;
      if (detectedNet && detectedNet !== network) {
        setNetwork(detectedNet);
      }
      const res = await initiateRouteNotePaymentApi({
        paymentMode: effectiveMode,
        method: effectiveMode === 'mobile_money' ? effectiveNetwork : 'Visa / Mastercard',
        phoneNumber: phoneNumber.trim() || undefined,
        countryCode: selectedCountry.code,
        countryName: selectedCountry.name,
        customerName: customerName.trim() || currentProfile?.displayName || 'Artist',
        customerEmail: customerEmail.trim() || firebaseUser?.email || '',
        city: city.trim() || undefined,
      });

      if (res.alreadyUnlocked) {
        unlockedRef.current = true;
        setPhase('paid');
        await loadStatus();
        return;
      }

      if (!res.paymentReference) {
        throw new Error('Lipila did not return a payment reference.');
      }

      setActiveRef(res.paymentReference);
      setCheckoutUrl(res.checkoutUrl || '');
      setInstructions(
        res.checkoutUrl
          ? 'Open the secure Lipila / ZynlePay card checkout below to enter your card number, expiry date (MM/YY), CVV, and OTP. This page updates automatically in real time.'
          : res.merchantInstructions || res.message || 'Approve the K150 Mobile Money prompt on your phone.'
      );
      setElapsedSec(0);
      failCountRef.current = 0;
      setPhase('polling');
      void loadStatus();
    } catch (err) {
      setPhase('failed');
      setPaymentMessage(err instanceof Error ? err.message : 'Unable to initiate Lipila K150 payment.');
    }
  };

  const accessGranted = Boolean(statusData?.accessGranted);
  const accessState = statusData?.accessState || (phase === 'polling' ? 'PENDING' : 'UNPAID');
  const statusBannerText = accessGranted
    ? 'VERIFIED — PERMANENT ACCESS ACTIVE'
    : accessState === 'PENDING' || phase === 'polling'
      ? 'PAYMENT PROCESSING — PLEASE WAIT'
      : 'PAYMENT REQUIRED — K150 ONCE';

  const feeZmw = statusData?.feeZmw || 150;
  const transactions: RouteNoteTransactionRecord[] = statusData?.transactions || [];
  const entitlement = statusData?.entitlement || null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#041127] via-[#071B3A] to-[#0A2245] text-white pb-36">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 space-y-8">
        {/* Hero Header */}
        <section className="relative overflow-hidden rounded-3xl border border-[#4B92FF]/25 bg-gradient-to-br from-[#0A234B]/95 via-[#0F2F60]/90 to-[#071B3A]/95 p-6 sm:p-10 shadow-[0_24px_60px_-24px_rgba(3,10,28,0.85)]">
          <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#236BCE]/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-[#4B92FF]/15 blur-3xl" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="space-y-4 max-w-2xl">
              <div className="flex flex-wrap items-center gap-3">
                <RouteNoteBrandMark size="lg" />
              </div>

              <div
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] sm:text-xs font-extrabold tracking-wide border ${
                  accessGranted
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : accessState === 'PENDING' || phase === 'polling'
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                      : 'bg-[#236BCE]/25 text-[#B6D4FF] border-[#4B92FF]/45'
                }`}
              >
                {accessGranted ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                ) : accessState === 'PENDING' || phase === 'polling' ? (
                  <Clock className="w-4 h-4 text-amber-300 animate-pulse shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-[#7AB3FF] shrink-0" />
                )}
                <span>{firebaseUser ? statusBannerText : 'PAYMENT REQUIRED — K150 ONCE'}</span>
              </div>

              <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-white">
                {accessGranted
                  ? 'ROUTENOTE DISTRIBUTION PORTAL'
                  : 'ROUTENOTE MUSIC DISTRIBUTION ACCESS'}
              </h1>
              <p className="text-sm sm:text-base text-blue-100/85 leading-relaxed">
                {accessGranted
                  ? 'Your Zedvevo RouteNote access is active. Continue to RouteNote to register or sign in, upload your music and manage your releases.'
                  : 'Unlock your music distribution access through RouteNote.'}
              </p>
            </div>

            {/* Price / Access Status Highlight */}
            <div className="w-full lg:w-80 rounded-2xl border border-[#4B92FF]/35 bg-white/[0.06] backdrop-blur-xl p-5 sm:p-6 space-y-3 shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
              {accessGranted ? (
                <>
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                    <InfinityIcon className="w-4 h-4" /> Permanent Access
                  </div>
                  <p className="font-display text-2xl font-extrabold text-white">Active Forever</p>
                  <p className="text-xs text-blue-100/75 leading-relaxed">
                    Bound permanently to your Zedvevo artist account across logins and devices. No recurring Zedvevo access fee.
                  </p>
                  <a
                    href={ROUTENOTE_OFFICIAL_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-[#236BCE] to-[#3B82F6] hover:from-[#1D5BB3] hover:to-[#2563EB] text-white text-xs font-extrabold tracking-wide shadow-[0_10px_28px_-10px_rgba(35,107,206,0.85)] transition-all"
                  >
                    OPEN ROUTENOTE <ExternalLink className="w-4 h-4" />
                  </a>
                </>
              ) : (
                <>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#93C5FD]">
                    One-Time Zedvevo Access Fee
                  </p>
                  <div className="flex items-baseline gap-2">
                    <span className="font-display text-4xl font-extrabold text-white tabular-nums">
                      K{feeZmw}
                    </span>
                    <span className="text-xs font-bold text-blue-200/80 uppercase">ZMW · Once</span>
                  </div>
                  <p className="text-xs font-bold text-emerald-300">K150 ONE-TIME PAYMENT</p>
                  <p className="text-xs text-blue-100/75 leading-relaxed">
                    Pay once and unlock permanent access from your Zedvevo artist account. No recurring Zedvevo access fee.
                  </p>
                  {!isZm && (
                    <p className="text-[11px] font-semibold text-sky-200 tabular-nums">
                      Approx. {formatZmwWithLocal(feeZmw, selectedCountry)}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Sign-in Prompt if not authenticated */}
        {!firebaseUser && (
          <section className="rounded-3xl border border-[#4B92FF]/30 bg-white/[0.05] backdrop-blur-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-2 max-w-xl">
              <h2 className="font-display text-xl font-extrabold text-white flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#6BA8FF]" /> Sign in to check or unlock your access
              </h2>
              <p className="text-sm text-blue-100/80 leading-relaxed">
                Permanent RouteNote Distribution access is tied securely to your authenticated Zedvevo artist account so it stays unlocked across every device.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="px-5 py-3 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-extrabold transition-colors"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('register')}
                className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-extrabold transition-colors"
              >
                Create Artist Account
              </button>
            </div>
          </section>
        )}

        {/* Loading / Error State */}
        {firebaseUser && loading && !statusData && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-10 text-center space-y-3">
            <RefreshCw className="w-6 h-6 text-[#6BA8FF] animate-spin mx-auto" />
            <p className="text-sm font-semibold text-blue-100/85">
              Verifying your permanent RouteNote entitlement...
            </p>
          </div>
        )}

        {loadError && (
          <div className="rounded-2xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-100 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" /> {loadError}
            </span>
            <button
              type="button"
              onClick={() => void loadStatus()}
              className="px-3 py-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 text-xs font-bold shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* UNLOCKED DISTRIBUTION HUB */}
        {firebaseUser && accessGranted && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Official RouteNote Portal Card */}
            <div className="lg:col-span-2 rounded-3xl border border-emerald-400/35 bg-gradient-to-br from-emerald-500/[0.09] via-[#0B254D]/90 to-[#071B3A]/95 backdrop-blur-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <RouteNoteBrandMark size="sm" />
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-extrabold">
                  <ShieldCheck className="w-3.5 h-3.5" /> VERIFIED — PERMANENT ACCESS ACTIVE
                </span>
              </div>

              <div className="space-y-2">
                <h2 className="font-display text-2xl font-extrabold text-white">
                  Launch the Official RouteNote Website
                </h2>
                <p className="text-sm text-blue-100/85 leading-relaxed">
                  Your Zedvevo portal access fee has been verified. Click below to open RouteNote directly in a secure new browser tab. No private passwords, API secrets, or payment data are ever passed in the URL.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={ROUTENOTE_OFFICIAL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-[#041127] font-extrabold text-sm shadow-[0_14px_34px_-12px_rgba(16,185,129,0.75)] transition-all w-full sm:w-auto"
                >
                  OPEN ROUTENOTE <ExternalLink className="w-4 h-4" />
                </a>
                <a
                  href={ROUTENOTE_SUPPORT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 py-4 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-blue-100 font-bold text-xs transition-colors w-full sm:w-auto"
                >
                  <HelpCircle className="w-4 h-4" /> Already Have a RouteNote Account?
                </a>
              </div>

              {/* Distribution Instructions */}
              <div className="border-t border-white/10 pt-5 space-y-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#93C5FD]">
                  Distribution Instructions
                </h3>
                <ol className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-blue-100/85">
                  {[
                    { step: '1', text: 'Click OPEN ROUTENOTE to visit the official https://www.routenote.com/ website.' },
                    { step: '2', text: 'Sign in to your existing RouteNote account or register a new artist account directly on RouteNote.' },
                    { step: '3', text: 'Upload lossless audio (WAV/FLAC), high-res cover artwork, metadata, and release credits.' },
                    { step: '4', text: 'Submit for RouteNote moderation and track your releases to Spotify, Apple Music, Boomplay, and more.' },
                  ].map((item) => (
                    <li
                      key={item.step}
                      className="flex items-start gap-2.5 rounded-2xl bg-white/[0.05] border border-white/10 p-3.5"
                    >
                      <span className="w-5 h-5 rounded-lg bg-[#236BCE]/40 text-white font-extrabold text-[11px] flex items-center justify-center shrink-0">
                        {item.step}
                      </span>
                      <span className="leading-relaxed">{item.text}</span>
                    </li>
                  ))}
                </ol>
                <p className="text-[11px] text-blue-200/70 leading-relaxed">
                  Note: Zedvevo provides this verified access gateway and does not embed or scrape RouteNote&apos;s internal dashboard. RouteNote account approval, revenue splits, and store distribution terms are managed directly by RouteNote.
                </p>
              </div>
            </div>

            {/* Payment Confirmation & Entitlement Details Card */}
            <aside className="rounded-3xl border border-[#4B92FF]/30 bg-white/[0.06] backdrop-blur-xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#6BA8FF]" /> Payment Confirmation
                </h3>
                <button
                  type="button"
                  onClick={() => void loadStatus()}
                  title="Refresh access status"
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-blue-100 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <dl className="space-y-3 text-xs">
                <div className="rounded-2xl bg-[#071B3A]/70 border border-white/10 p-3.5">
                  <dt className="text-blue-200/70 font-semibold">Access Status</dt>
                  <dd className="text-emerald-300 font-extrabold mt-0.5 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Permanent Access Active
                  </dd>
                </div>
                <div className="rounded-2xl bg-[#071B3A]/70 border border-white/10 p-3.5">
                  <dt className="text-blue-200/70 font-semibold">Amount Paid</dt>
                  <dd className="text-white font-extrabold mt-0.5 tabular-nums">
                    {entitlement?.paymentStatus === 'admin_grant'
                      ? 'Admin Portal Grant (Zedvevo Access)'
                      : `K${entitlement?.amount ?? 150} ${entitlement?.currency || 'ZMW'} (Once-Off)`}
                  </dd>
                </div>
                <div className="rounded-2xl bg-[#071B3A]/70 border border-white/10 p-3.5">
                  <dt className="text-blue-200/70 font-semibold">Transaction Reference</dt>
                  <dd className="text-blue-100 font-mono text-[11px] break-all mt-0.5">
                    {entitlement?.paymentReference || '—'}
                  </dd>
                </div>
                <div className="rounded-2xl bg-[#071B3A]/70 border border-white/10 p-3.5">
                  <dt className="text-blue-200/70 font-semibold">Unlocked On</dt>
                  <dd className="text-white font-semibold mt-0.5">
                    {formatDate(entitlement?.accessGrantedAt || entitlement?.updatedAt)}
                  </dd>
                </div>
                <div className="rounded-2xl bg-[#071B3A]/70 border border-white/10 p-3.5">
                  <dt className="text-blue-200/70 font-semibold">Payment Method</dt>
                  <dd className="text-white font-semibold mt-0.5">
                    {entitlement?.paymentMethod || 'Lipila Verified'}
                  </dd>
                </div>
              </dl>

              <p className="text-[11px] text-blue-200/70 leading-relaxed">
                This entitlement never expires and follows your Zedvevo account ({firebaseUser.email || currentProfile?.displayName}). You will never be charged again.
              </p>
            </aside>
          </div>
        )}

        {/* UNPAID / PAYMENT PROCESSING SECTION */}
        {firebaseUser && !accessGranted && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Blue Glassmorphism Payment Card */}
            <div className="lg:col-span-3 rounded-3xl border border-[#4B92FF]/35 bg-white/[0.06] backdrop-blur-2xl p-6 sm:p-8 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.65)] space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-extrabold text-white">
                    Pay K{feeZmw} with Lipila
                  </h2>
                  <p className="text-xs text-blue-200/75 mt-0.5">
                    Verified server-side before unlocking permanent RouteNote access.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" /> Secure Payment Verification
                </span>
              </div>

              {phase === 'polling' ? (
                <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <RefreshCw className="w-5 h-5 text-amber-300 animate-spin mt-0.5 shrink-0" />
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-extrabold text-amber-200">
                        PAYMENT PROCESSING — PLEASE WAIT
                      </p>
                      <p className="text-xs text-blue-100/85 leading-relaxed">
                        {instructions || 'Complete your K150 payment prompt. We verify your payment directly with Lipila before unlocking access.'}
                      </p>
                      <p className="text-[11px] font-mono text-blue-200/75 break-all pt-1">
                        Ref: {activeRef} · Checking automatically ({elapsedSec}s)
                      </p>
                    </div>
                  </div>

                  {checkoutUrl && (
                    <a
                      href={checkoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl bg-gradient-to-r from-[#236BCE] to-[#3B82F6] hover:from-[#1D5BB3] hover:to-[#2563EB] text-white text-xs font-extrabold shadow-lg transition-all"
                    >
                      <CreditCard className="w-4 h-4 shrink-0" />
                      <span>Enter Card Number, Expiry &amp; CVV — Open Secure Checkout</span>
                      <ExternalLink className="w-4 h-4 shrink-0" />
                    </a>
                  )}

                  {paymentMessage && (
                    <p className="text-xs text-amber-100 bg-black/25 rounded-xl px-3 py-2">{paymentMessage}</p>
                  )}

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={manualChecking}
                      onClick={() => void verifyReferenceNow(activeRef, true)}
                      className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${manualChecking ? 'animate-spin' : ''}`} />
                      Verify Payment Status
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhase('idle');
                        setPaymentMessage('');
                      }}
                      className="px-4 py-2.5 rounded-xl bg-transparent border border-white/20 hover:bg-white/10 text-blue-100 text-xs font-semibold transition-colors"
                    >
                      Start New Payment Attempt
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handlePaySubmit} className="space-y-4">
                  {/* Country selector */}
                  <div>
                    <label className="block text-xs font-bold text-blue-100 mb-1.5">
                      Country &amp; Currency
                    </label>
                    <div className="flex items-center gap-2 rounded-xl bg-[#071B3A]/80 border border-white/15 px-3 py-2.5">
                      <Globe className="w-4 h-4 text-[#6BA8FF] shrink-0" />
                      <select
                        value={selectedCountry.code}
                        onChange={(e) => {
                          const next = findCountryInfo(e.target.value);
                          setCountryCode(next.code);
                          if (!isZambiaCountry(next.code)) setPayMode('card');
                        }}
                        className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none"
                      >
                        {AFRICAN_AND_GLOBAL_COUNTRIES.map((c) => (
                          <option key={c.code} value={c.code} className="bg-[#071B3A] text-white">
                            {c.name} ({c.currency})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Method switch */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!isZm}
                      onClick={() => setPayMode('mobile_money')}
                      className={`px-3 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all ${
                        payMode === 'mobile_money' && isZm
                          ? 'bg-[#236BCE] border-[#6BA8FF] text-white shadow-[0_0_18px_rgba(35,107,206,0.45)]'
                          : 'bg-white/[0.04] border-white/15 text-blue-100/75 hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed'
                      }`}
                    >
                      <Smartphone className="w-4 h-4" /> Mobile Money
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayMode('card')}
                      className={`px-3 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all ${
                        payMode === 'card' || !isZm
                          ? 'bg-[#236BCE] border-[#6BA8FF] text-white shadow-[0_0_18px_rgba(35,107,206,0.45)]'
                          : 'bg-white/[0.04] border-white/15 text-blue-100/75 hover:bg-white/[0.09]'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" /> Visa / Mastercard
                    </button>
                  </div>

                  {payMode === 'mobile_money' && isZm ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {MOBILE_NETWORKS.map((net) => (
                          <button
                            key={net.name}
                            type="button"
                            onClick={() => setNetwork(net.name)}
                            className={`p-3 rounded-xl border text-left transition-all ${
                              network === net.name
                                ? 'bg-[#236BCE]/30 border-[#6BA8FF] text-white'
                                : 'bg-[#071B3A]/60 border-white/15 text-blue-100/80 hover:border-white/30'
                            }`}
                          >
                            <p className="text-xs font-extrabold">{net.name.replace(' Mobile Money', '').replace(' Money', '')}</p>
                            <p className="text-[10px] text-blue-200/70 mt-0.5">{net.hint}</p>
                          </button>
                        ))}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-blue-100 mb-1.5">
                          Mobile Money Phone Number
                        </label>
                        <input
                          type="tel"
                          required
                          value={phoneNumber}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPhoneNumber(val);
                            const detected = detectZambianNetwork(val);
                            if (detected) setNetwork(detected);
                          }}
                          placeholder="e.g. 0977123456"
                          className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-3 text-sm text-white placeholder:text-blue-200/40 focus:outline-none focus:border-[#4B92FF]"
                        />
                        {detectZambianNetwork(phoneNumber) && (
                          <p className="text-[11px] text-[#7AB3FF] mt-1 font-semibold">
                            Detected network: {detectZambianNetwork(phoneNumber)}
                          </p>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-blue-100 mb-1">Full Name</label>
                        <input
                          type="text"
                          required
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="Artist or legal name"
                          className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3 py-2.5 text-xs text-white placeholder:text-blue-200/40 focus:outline-none focus:border-[#4B92FF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-blue-100 mb-1">Billing Email</label>
                        <input
                          type="email"
                          required
                          value={customerEmail}
                          onChange={(e) => setCustomerEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3 py-2.5 text-xs text-white placeholder:text-blue-200/40 focus:outline-none focus:border-[#4B92FF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-blue-100 mb-1">Phone (optional)</label>
                        <input
                          type="tel"
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          placeholder="+260..."
                          className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3 py-2.5 text-xs text-white placeholder:text-blue-200/40 focus:outline-none focus:border-[#4B92FF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-blue-100 mb-1">City (optional)</label>
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Lusaka"
                          className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3 py-2.5 text-xs text-white placeholder:text-blue-200/40 focus:outline-none focus:border-[#4B92FF]"
                        />
                      </div>
                      <div className="sm:col-span-2 rounded-xl border border-[#4B92FF]/30 bg-[#071B3A]/75 px-3 py-2.5 text-[11px] text-blue-100/85 leading-relaxed">
                        <strong className="text-white">Next step:</strong> Tap{' '}
                        <strong>Pay K{feeZmw} with Lipila</strong> to open Lipila&apos;s encrypted ZynlePay card page where you enter your{' '}
                        <strong>card number, expiry date (MM/YY), CVV, and 3D Secure OTP</strong>. For your security, card details are never entered on or stored by Zedvevo.
                      </div>
                    </div>
                  )}

                  {paymentMessage && (
                    <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-100 flex items-start gap-2">
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{paymentMessage}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={phase === 'initiating'}
                    className="w-full py-4 px-5 rounded-2xl bg-gradient-to-r from-[#236BCE] to-[#3B82F6] hover:from-[#1D5BB3] hover:to-[#2563EB] text-white font-extrabold text-sm tracking-wide shadow-[0_14px_34px_-12px_rgba(35,107,206,0.85)] flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                  >
                    {phase === 'initiating' ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> Starting Lipila Checkout...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" /> Pay K{feeZmw} with Lipila
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-center text-blue-200/70">
                    Access unlocks only after official Lipila server-side confirmation of <strong>ZMW {feeZmw}.00</strong>. RouteNote is never opened before payment verification.
                  </p>
                </form>
              )}
            </div>

            {/* Instructions, Transparency & Support Column */}
            <aside className="lg:col-span-2 space-y-5">
              <div className="rounded-3xl border border-white/15 bg-white/[0.05] backdrop-blur-xl p-6 space-y-4">
                <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                  <Music2 className="w-4 h-4 text-[#6BA8FF]" /> Payment Instructions
                </h3>
                <ul className="space-y-2.5 text-xs text-blue-100/85 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#6BA8FF] shrink-0 mt-0.5" />
                    <span>Enter your Mobile Money number (or Visa/Mastercard details) and tap <strong>Pay K{feeZmw} with Lipila</strong>.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#6BA8FF] shrink-0 mt-0.5" />
                    <span>Approve the Lipila prompt on your phone (or complete card checkout). Pending or failed attempts never unlock access.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#6BA8FF] shrink-0 mt-0.5" />
                    <span>Once verified server-side, your account permanently unlocks the official RouteNote Distribution Portal button.</span>
                  </li>
                </ul>

                <div className="rounded-2xl border border-[#4B92FF]/25 bg-[#071B3A]/70 p-3.5 text-[11px] text-blue-100/80 leading-relaxed">
                  <strong className="text-white block mb-1">Important Transparency Notice</strong>
                  K{feeZmw} is a one-time <strong>Zedvevo Distribution Access Fee</strong>. It does not guarantee RouteNote account approval or replace RouteNote&apos;s own platform terms. You will register or sign in directly on the official RouteNote website after verification.
                </div>
              </div>

              <div className="rounded-3xl border border-white/15 bg-white/[0.05] backdrop-blur-xl p-6 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowTerms((v) => !v)}
                  className="w-full flex items-center justify-between text-left text-xs font-extrabold text-white"
                >
                  <span>Terms &amp; Conditions</span>
                  <span className="text-[#6BA8FF]">{showTerms ? 'Hide' : 'Read'}</span>
                </button>
                {showTerms && (
                  <div className="text-[11px] text-blue-100/75 leading-relaxed space-y-2 pt-1 border-t border-white/10">
                    <p>
                      The K{feeZmw} ZMW fee is a once-off access fee charged by Zedvevo to permanently unlock the RouteNote Distribution Hub link on your authenticated artist account.
                    </p>
                    <p>
                      Entitlements are tied to one Zedvevo artist account and cannot be transferred or shared. Verified access survives logout, login, and device changes and does not expire.
                    </p>
                    <p>
                      External music distribution, store deliveries, royalties, and account verification are handled solely by RouteNote under RouteNote&apos;s own terms and policies.
                    </p>
                  </div>
                )}

                <div className="border-t border-white/10 pt-3 flex items-start gap-2.5 text-xs text-blue-100/80">
                  <Mail className="w-4 h-4 text-[#6BA8FF] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-white">Payment Support</p>
                    <p className="text-[11px] text-blue-200/75 mt-0.5">
                      If money was deducted and access has not unlocked, email{' '}
                      <a href="mailto:support@zedvevo.xyz" className="text-[#7AB3FF] underline">
                        support@zedvevo.xyz
                      </a>{' '}
                      with your Lipila transaction reference.
                    </p>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* Artist Transaction History */}
        {firebaseUser && transactions.length > 0 && (
          <section className="rounded-3xl border border-white/15 bg-white/[0.05] backdrop-blur-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#6BA8FF]" /> Your RouteNote Payment History ({transactions.length})
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('artist_dashboard')}
                className="text-xs font-bold text-[#7AB3FF] hover:text-white transition-colors"
              >
                Open Artist Studio
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-blue-200/65 border-b border-white/10">
                  <tr>
                    <th className="py-2.5 pr-4">Reference</th>
                    <th className="py-2.5 pr-4">Amount</th>
                    <th className="py-2.5 pr-4">Method</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Date</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {transactions.map((tx) => (
                    <tr key={tx.paymentReference}>
                      <td className="py-3 pr-4 font-mono text-[11px] text-blue-100 whitespace-nowrap">
                        {tx.paymentReference}
                      </td>
                      <td className="py-3 pr-4 font-bold text-white whitespace-nowrap tabular-nums">
                        K{tx.amount} {tx.currency}
                      </td>
                      <td className="py-3 pr-4 text-blue-100/80 whitespace-nowrap">{tx.paymentMethod}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${statusBadgeStyle(tx.status)}`}>
                          {tx.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-blue-200/75 whitespace-nowrap">{formatDate(tx.verifiedAt || tx.createdAt)}</td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {tx.status !== 'paid' && !accessGranted ? (
                          <button
                            type="button"
                            disabled={manualChecking}
                            onClick={() => void verifyReferenceNow(tx.paymentReference, true)}
                            className="px-2.5 py-1 rounded-lg bg-[#236BCE]/30 hover:bg-[#236BCE]/50 border border-[#6BA8FF]/40 text-blue-100 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${manualChecking ? 'animate-spin' : ''}`} /> Verify
                          </button>
                        ) : (
                          <span className="text-[11px] text-blue-200/40">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
