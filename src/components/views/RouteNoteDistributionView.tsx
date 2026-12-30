import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Disc3,
  Globe,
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
import { DistributionStudioPanel } from './DistributionStudioPanel';

const MOBILE_NETWORKS: Array<{ name: MobileMoneyNetwork; hint: string }> = [
  { name: 'MTN Mobile Money', hint: '096 / 076' },
  { name: 'Airtel Money', hint: '097 / 077' },
  { name: 'Zamtel Money', hint: '095 / 075' },
];

interface RouteNoteDistributionViewProps {
  setActiveTab: (tab: string) => void;
}

const DistributionBrandMark: React.FC = () => (
  <div className="inline-flex items-center gap-3">
    <div
      className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0"
      aria-hidden="true"
    >
      <Disc3 className="w-6 h-6 text-white" />
    </div>
    <div>
      <p className="font-display font-extrabold tracking-tight text-white leading-none text-xl sm:text-2xl">
        Music Distribution
      </p>
      <p className="text-[11px] font-semibold text-blue-100/80 mt-0.5">
        In-App Zedvevo Release Studio
      </p>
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
  if (status === 'paid' || status === 'admin_grant' || status === 'free') {
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  }
  if (status === 'pending') return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-rose-100 text-rose-800 border-rose-200';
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
  const { firebaseUser, currentProfile, openAuthModal, isAdmin, adminSettings } = useZedvevo();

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
            `Your K${data.feeZmw ?? adminSettings.distributionFeeZmw ?? 150} payment is waiting for confirmation from Lipila.`
        );
        setPhase('polling');
      } else {
        setPhase((prev) => (prev === 'failed' ? 'failed' : 'idle'));
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to verify your Distribution access status.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser?.uid, adminSettings.distributionFeeZmw]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Resume checking if returning from Lipila card verification with ?rnRef=...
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
          setPaymentMessage('Payment verified! Your permanent Music Distribution studio is now unlocked.');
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
          setInstructions(
            res.message || `Your K${res.amount ?? statusData?.feeZmw ?? adminSettings.distributionFeeZmw ?? 150} payment is waiting for confirmation from Lipila.`
          );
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
    [loadStatus, statusData?.feeZmw, adminSettings.distributionFeeZmw]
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

  const feeZmw =
    typeof statusData?.feeZmw === 'number'
      ? statusData.feeZmw
      : Number.isFinite(Number(adminSettings.distributionFeeZmw)) && Number(adminSettings.distributionFeeZmw) >= 0
        ? Number(adminSettings.distributionFeeZmw)
        : 150;
  const isAdminFree = Boolean(isAdmin || statusData?.isAdminFree);
  const accessGranted = Boolean(statusData?.accessGranted || isAdminFree);
  const accessState = statusData?.accessState || (phase === 'polling' ? 'PENDING' : 'UNPAID');
  const statusBannerText = isAdminFree
    ? 'VERIFIED — ADMIN FREE ACCESS ACTIVE'
    : accessGranted
      ? 'VERIFIED — PERMANENT ACCESS ACTIVE'
      : accessState === 'PENDING' || phase === 'polling'
        ? 'PAYMENT PROCESSING — PLEASE WAIT'
        : feeZmw <= 0
          ? 'FREE ACCESS — UNLOCK NOW (K0)'
          : `PAYMENT REQUIRED — K${feeZmw} ONCE`;

  const transactions: RouteNoteTransactionRecord[] = statusData?.transactions || [];
  const entitlement = statusData?.entitlement || null;

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentMessage('');
    setLoadError('');

    const effectiveMode = isZm ? payMode : 'card';
    if (feeZmw > 0 && effectiveMode === 'mobile_money' && !phoneNumber.trim()) {
      setPaymentMessage('Enter your MTN, Airtel, or Zamtel Mobile Money number.');
      return;
    }
    if (feeZmw > 0 && effectiveMode === 'card' && (!customerName.trim() || !customerEmail.trim().includes('@'))) {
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

      if (res.alreadyUnlocked || res.adminBypass || res.freeUnlock) {
        unlockedRef.current = true;
        setPhase('paid');
        if (res.message) setPaymentMessage(res.message);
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
          ? 'Complete card verification in the secure Lipila payment window. This page unlocks automatically right after confirmation.'
          : res.merchantInstructions || res.message || `Approve the K${res.amount ?? feeZmw} Mobile Money prompt on your phone.`
      );
      setElapsedSec(0);
      failCountRef.current = 0;
      setPhase('polling');
      void loadStatus();
    } catch (err) {
      setPhase('failed');
      setPaymentMessage(err instanceof Error ? err.message : 'Unable to initiate Lipila payment.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-6 pb-36">
      {/* Native Zedvevo Header Banner (matches Album Studio & Artist Dashboard) */}
      <section className="rounded-3xl bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#1D4E9E] text-white p-6 sm:p-8 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <DistributionBrandMark />

            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-extrabold tracking-wide border ${
                accessGranted
                  ? 'bg-emerald-500/20 text-emerald-100 border-emerald-300/40'
                  : accessState === 'PENDING' || phase === 'polling'
                    ? 'bg-amber-500/20 text-amber-100 border-amber-300/40'
                    : 'bg-white/15 text-blue-50 border-white/25'
              }`}
            >
              {accessGranted ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              ) : accessState === 'PENDING' || phase === 'polling' ? (
                <Clock className="w-3.5 h-3.5 text-amber-300 animate-pulse shrink-0" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-blue-200 shrink-0" />
              )}
              <span>
                {firebaseUser
                  ? statusBannerText
                  : feeZmw <= 0
                    ? 'FREE ACCESS — SIGN IN TO UNLOCK'
                    : `PAYMENT REQUIRED — K${feeZmw} ONCE`}
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-white">
              {accessGranted ? 'Global Music Distribution Studio' : 'Music Distribution Access'}
            </h1>
            <p className="text-xs sm:text-sm text-blue-100/85 leading-relaxed">
              {accessGranted
                ? 'Prepare releases from your uploaded Zedvevo songs, upload cover art, pick target streaming stores, and track submission status directly inside Zedvevo.'
                : 'Unlock permanent access to Zedvevo Music Distribution and deliver your releases to Spotify, Apple Music, Boomplay, Audiomack, YouTube Music, TikTok, and more — all inside the app.'}
            </p>
          </div>

          {/* Right Highlight Badge */}
          <div className="w-full lg:w-72 rounded-2xl bg-white/10 border border-white/20 backdrop-blur-md p-5 space-y-2.5 shrink-0">
            {accessGranted ? (
              <>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-200">
                  <InfinityIcon className="w-4 h-4" /> {isAdminFree ? 'Admin Free Access' : 'Permanent Access'}
                </div>
                <p className="font-display text-xl font-extrabold text-white">
                  {isAdminFree ? 'FREE (K0 Admin)' : 'Active Forever'}
                </p>
                <p className="text-[11px] text-blue-100/80 leading-relaxed">
                  {isAdminFree
                    ? 'Full in-app Distribution Studio unlocked automatically for your administrator account.'
                    : 'Bound permanently to your Zedvevo artist account across logins and devices.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    document
                      .getElementById('zedvevo-distribution-studio')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="w-full mt-1 px-4 py-2.5 rounded-xl bg-white text-[#071B3A] hover:bg-blue-50 text-xs font-extrabold transition-colors"
                >
                  Open Studio Below
                </button>
              </>
            ) : (
              <>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-blue-100">
                  One-Time Access Fee
                </p>
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-4xl font-extrabold text-white tabular-nums">
                    K{feeZmw}
                  </span>
                  <span className="text-xs font-bold text-blue-100/80 uppercase">
                    {feeZmw <= 0 ? 'ZMW · Free' : 'ZMW · Once'}
                  </span>
                </div>
                <p className="text-[11px] font-bold text-emerald-200">
                  {feeZmw <= 0 ? 'FREE PERMANENT ACCESS' : `K${feeZmw} ONE-TIME PAYMENT`}
                </p>
                {!isZm && feeZmw > 0 && (
                  <p className="text-[11px] font-semibold text-blue-100 tabular-nums">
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
        <section className="ios-card p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-xl">
            <h2 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
              <Lock className="w-5 h-5 text-[#236BCE]" /> Sign in to check or unlock your access
            </h2>
            <p className="text-xs sm:text-sm text-[#5A6B82] leading-relaxed">
              Your Music Distribution Studio access stays tied securely to your Zedvevo artist account across every device.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="px-5 py-2.5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-extrabold transition-colors"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('register')}
              className="px-5 py-2.5 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-extrabold transition-colors"
            >
              Create Artist Account
            </button>
          </div>
        </section>
      )}

      {/* Loading / Error State */}
      {firebaseUser && loading && !statusData && (
        <div className="ios-card p-10 text-center space-y-3">
          <RefreshCw className="w-6 h-6 text-[#236BCE] animate-spin mx-auto" />
          <p className="text-xs sm:text-sm font-semibold text-[#5A6B82]">
            Verifying your distribution access...
          </p>
        </div>
      )}

      {loadError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" /> {loadError}
          </span>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* UNLOCKED NATIVE IN-APP DISTRIBUTION STUDIO */}
      {firebaseUser && accessGranted && (
        <DistributionStudioPanel
          entitlement={entitlement}
          onRefreshStatus={() => void loadStatus()}
        />
      )}

      {/* UNPAID / PAYMENT PROCESSING SECTION */}
      {firebaseUser && !accessGranted && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 ios-card p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#071B3A]">
                  {feeZmw <= 0 ? 'Unlock Free Distribution Access' : `Pay K${feeZmw} with Lipila`}
                </h2>
                <p className="text-xs text-[#5A6B82] mt-0.5">
                  Verified server-side before unlocking the in-app Distribution Studio.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5" /> Secure Verification
              </span>
            </div>

            {phase === 'polling' ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <RefreshCw className="w-5 h-5 text-amber-600 animate-spin mt-0.5 shrink-0" />
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-extrabold text-amber-900">
                      PAYMENT PROCESSING — PLEASE WAIT
                    </p>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      {instructions || `Complete your K${feeZmw} payment prompt. We verify your payment directly with Lipila before unlocking access.`}
                    </p>
                    <p className="text-[11px] font-mono text-amber-900/75 break-all pt-1">
                      Ref: {activeRef} · Checking automatically ({elapsedSec}s)
                    </p>
                  </div>
                </div>

                {checkoutUrl && (
                  <a
                    href={checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-extrabold transition-colors"
                  >
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <span>Complete Secure Card Verification</span>
                  </a>
                )}

                {paymentMessage && (
                  <p className="text-xs text-amber-900 bg-white border border-amber-200 rounded-xl px-3 py-2">
                    {paymentMessage}
                  </p>
                )}

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={manualChecking}
                    onClick={() => void verifyReferenceNow(activeRef, true)}
                    className="px-4 py-2.5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-60"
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
                    className="px-4 py-2.5 rounded-xl bg-white border border-[#DCE6F2] text-[#071B3A] text-xs font-semibold"
                  >
                    Start New Attempt
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handlePaySubmit} className="space-y-4">
                {feeZmw > 0 && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-[#071B3A] mb-1.5">
                        Country &amp; Currency
                      </label>
                      <div className="flex items-center gap-2 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 py-2.5">
                        <Globe className="w-4 h-4 text-[#236BCE] shrink-0" />
                        <select
                          value={selectedCountry.code}
                          onChange={(e) => {
                            const next = findCountryInfo(e.target.value);
                            setCountryCode(next.code);
                            if (!isZambiaCountry(next.code)) setPayMode('card');
                          }}
                          className="w-full bg-transparent text-xs font-semibold text-[#142238] focus:outline-none"
                        >
                          {AFRICAN_AND_GLOBAL_COUNTRIES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({c.currency})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!isZm}
                        onClick={() => setPayMode('mobile_money')}
                        className={`px-3 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all ${
                          payMode === 'mobile_money' && isZm
                            ? 'bg-[#071B3A] border-[#071B3A] text-white'
                            : 'bg-[#F5F7FA] border-[#DCE6F2] text-[#5A6B82] hover:text-[#071B3A] disabled:opacity-40 disabled:cursor-not-allowed'
                        }`}
                      >
                        <Smartphone className="w-4 h-4" /> Mobile Money
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayMode('card')}
                        className={`px-3 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all ${
                          payMode === 'card' || !isZm
                            ? 'bg-[#071B3A] border-[#071B3A] text-white'
                            : 'bg-[#F5F7FA] border-[#DCE6F2] text-[#5A6B82] hover:text-[#071B3A]'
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
                                  ? 'bg-[#EDF3FC] border-[#236BCE] text-[#071B3A]'
                                  : 'bg-[#F8FAFD] border-[#DCE6F2] text-[#5A6B82] hover:border-[#236BCE]/50'
                              }`}
                            >
                              <p className="text-xs font-extrabold">
                                {net.name.replace(' Mobile Money', '').replace(' Money', '')}
                              </p>
                              <p className="text-[10px] mt-0.5">{net.hint}</p>
                            </button>
                          ))}
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-[#071B3A] mb-1.5">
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
                            className="w-full rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3.5 py-3 text-sm text-[#142238] focus:outline-none focus:border-[#236BCE]"
                          />
                          {detectZambianNetwork(phoneNumber) && (
                            <p className="text-[11px] text-[#236BCE] mt-1 font-semibold">
                              Detected network: {detectZambianNetwork(phoneNumber)}
                            </p>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-[#071B3A] mb-1">Full Name</label>
                          <input
                            type="text"
                            required
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="Artist or legal name"
                            className="w-full rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 py-2.5 text-xs text-[#142238] focus:outline-none focus:border-[#236BCE]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-[#071B3A] mb-1">Billing Email</label>
                          <input
                            type="email"
                            required
                            value={customerEmail}
                            onChange={(e) => setCustomerEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="w-full rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 py-2.5 text-xs text-[#142238] focus:outline-none focus:border-[#236BCE]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-[#071B3A] mb-1">Phone (optional)</label>
                          <input
                            type="tel"
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value)}
                            placeholder="+260..."
                            className="w-full rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 py-2.5 text-xs text-[#142238] focus:outline-none focus:border-[#236BCE]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-[#071B3A] mb-1">City (optional)</label>
                          <input
                            type="text"
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            placeholder="Lusaka"
                            className="w-full rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 py-2.5 text-xs text-[#142238] focus:outline-none focus:border-[#236BCE]"
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}

                {paymentMessage && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{paymentMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={phase === 'initiating'}
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  {phase === 'initiating' ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      {feeZmw <= 0 ? 'Unlocking Free Access...' : 'Starting Lipila Checkout...'}
                    </>
                  ) : feeZmw <= 0 ? (
                    <>
                      <Sparkles className="w-4 h-4" /> Unlock Free Access (K0)
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" /> Pay K{feeZmw} with Lipila
                    </>
                  )}
                </button>

                <p className="text-[11px] text-center text-[#5A6B82]">
                  {feeZmw <= 0
                    ? 'Unlocking opens the full in-app Distribution Studio immediately inside Zedvevo.'
                    : `Access unlocks right inside this page immediately after server-side confirmation of ZMW ${feeZmw}.00.`}
                </p>
              </form>
            )}
          </div>

          <aside className="lg:col-span-2 space-y-5">
            <div className="ios-card p-6 space-y-4">
              <h3 className="font-display text-sm font-extrabold text-[#071B3A] flex items-center gap-2">
                <Music2 className="w-4 h-4 text-[#236BCE]" /> How It Works
              </h3>
              <ul className="space-y-2.5 text-xs text-[#5A6B82] leading-relaxed">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#236BCE] shrink-0 mt-0.5" />
                  <span>Unlock permanent access once on your Zedvevo artist account.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#236BCE] shrink-0 mt-0.5" />
                  <span>The full Distribution Studio opens directly right here — no redirects to external websites.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#236BCE] shrink-0 mt-0.5" />
                  <span>Submit releases, select streaming stores, export CSV/JSON sheets, and track review status inside the app.</span>
                </li>
              </ul>
            </div>

            <div className="ios-card p-6 space-y-3">
              <button
                type="button"
                onClick={() => setShowTerms((v) => !v)}
                className="w-full flex items-center justify-between text-left text-xs font-extrabold text-[#071B3A]"
              >
                <span>Terms &amp; Conditions</span>
                <span className="text-[#236BCE]">{showTerms ? 'Hide' : 'Read'}</span>
              </button>
              {showTerms && (
                <div className="text-[11px] text-[#5A6B82] leading-relaxed space-y-2 pt-2 border-t border-[#EDF3FC]">
                  <p>
                    The K{feeZmw} ZMW fee is a once-off access fee charged by Zedvevo to permanently unlock the in-app Music Distribution Studio on your authenticated artist account.
                  </p>
                  <p>
                    Entitlements are tied to one artist account, survive logout and device changes, and do not expire.
                  </p>
                </div>
              )}
              <div className="border-t border-[#EDF3FC] pt-3 flex items-start gap-2.5 text-xs text-[#5A6B82]">
                <Mail className="w-4 h-4 text-[#236BCE] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-[#071B3A]">Payment Support</p>
                  <p className="text-[11px] mt-0.5">
                    Need help? Email{' '}
                    <a href="mailto:support@zedvevo.xyz" className="text-[#236BCE] underline">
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
        <section className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold text-[#071B3A] flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[#236BCE]" /> Your Distribution Payment History ({transactions.length})
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('artist_dashboard')}
              className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] transition-colors"
            >
              Open Artist Studio
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase tracking-wider text-[#5A6B82] border-b border-[#DCE6F2]">
                <tr>
                  <th className="py-2.5 pr-4">Reference</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Method</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF3FC]">
                {transactions.map((tx) => (
                  <tr key={tx.paymentReference}>
                    <td className="py-3 pr-4 font-mono text-[11px] text-[#142238] whitespace-nowrap">
                      {tx.paymentReference}
                    </td>
                    <td className="py-3 pr-4 font-bold text-[#071B3A] whitespace-nowrap tabular-nums">
                      K{tx.amount} {tx.currency}
                    </td>
                    <td className="py-3 pr-4 text-[#5A6B82] whitespace-nowrap">{tx.paymentMethod}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${statusBadgeStyle(tx.status)}`}>
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-[#5A6B82] whitespace-nowrap">{formatDate(tx.verifiedAt || tx.createdAt)}</td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {tx.status !== 'paid' && !accessGranted ? (
                        <button
                          type="button"
                          disabled={manualChecking}
                          onClick={() => void verifyReferenceNow(tx.paymentReference, true)}
                          className="px-2.5 py-1 rounded-lg bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#236BCE] text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${manualChecking ? 'animate-spin' : ''}`} /> Verify
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#8B9BB2]">—</span>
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
  );
};
