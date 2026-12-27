import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  Heart,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { MobileMoneyNetwork } from '../../types';
import {
  AFRICAN_AND_GLOBAL_COUNTRIES,
  ZAMBIA_COUNTRY,
  convertLocalToZmw,
  convertZmwToLocal,
  fetchDetectedCountryInfo,
  findCountryInfo,
  formatLocalAmount,
  isZambiaCountry,
} from '../../utils/africanCountries';
import { useZedvevo } from '../../context/ZedvevoContext';

const MOBILE_NETWORKS: Array<{ name: MobileMoneyNetwork; hint: string }> = [
  { name: 'MTN Mobile Money', hint: '096 / 076' },
  { name: 'Airtel Money', hint: '097 / 077' },
  { name: 'Zamtel Money', hint: '095 / 075' },
];

const QUICK_PRESETS_ZMW = [20, 50, 100, 250, 500];

function detectZambianNetwork(raw: string): MobileMoneyNetwork | null {
  const digits = raw.replace(/[\s\-().+]/g, '');
  const local = digits.startsWith('260') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  if (/^(96|76)/.test(local)) return 'MTN Mobile Money';
  if (/^(97|77)/.test(local)) return 'Airtel Money';
  if (/^(95|75)/.test(local)) return 'Zamtel Money';
  return null;
}

export const ContributePageView: React.FC = () => {
  const { firebaseUser, currentProfile } = useZedvevo();

  const [countryCode, setCountryCode] = useState(ZAMBIA_COUNTRY.code);
  const [payMethod, setPayMethod] = useState<'mobile_money' | 'card'>('mobile_money');
  const [network, setNetwork] = useState<MobileMoneyNetwork>('MTN Mobile Money');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [supporterName, setSupporterName] = useState(currentProfile?.displayName || '');
  const [cardEmail, setCardEmail] = useState(firebaseUser?.email || currentProfile?.contactEmail || '');
  const [cardPhone, setCardPhone] = useState(currentProfile?.contactPhone || '');
  const [cardCity, setCardCity] = useState(currentProfile?.city || '');
  const [message, setMessage] = useState('');
  const [amountInput, setAmountInput] = useState('50');

  const [phase, setPhase] = useState<'select' | 'initiating' | 'awaiting' | 'paid' | 'failed'>('select');
  const [paymentRef, setPaymentRef] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [instructions, setInstructions] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [summary, setSummary] = useState<{ totalCount: number; totalZmw: number } | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const pollStartRef = useRef(0);
  const paidRef = useRef(false);

  const selectedCountry = findCountryInfo(countryCode);
  const isZm = isZambiaCountry(selectedCountry.code);

  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/contribute` : 'https://www.zedvevo.xyz/contribute';

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch('/api/contributions/summary', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { totalCount?: number; totalZmw?: number };
        setSummary({
          totalCount: Number(data.totalCount || 0),
          totalZmw: Number(data.totalZmw || 0),
        });
      }
    } catch {
      // Optional summary
    }
  }, []);

  useEffect(() => {
    void loadSummary();
    void fetchDetectedCountryInfo().then((info) => {
      setCountryCode(info.code);
      if (!isZambiaCountry(info.code)) {
        setPayMethod('card');
      }
      const presetLocal = convertZmwToLocal(50, info);
      setAmountInput(String(presetLocal || 50));
    });
  }, [loadSummary]);

  // Resume checking if redirected back from card checkout with ?contributionRef=...
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const refParam = qs.get('contributionRef');
    if (refParam && !paidRef.current) {
      setPaymentRef(refParam);
      setPhase('awaiting');
    }
  }, []);

  useEffect(() => {
    if (!isZm && payMethod !== 'card') {
      setPayMethod('card');
    }
  }, [isZm, payMethod]);

  const checkStatus = useCallback(
    async (refId: string) => {
      if (!refId || paidRef.current) return;
      try {
        const res = await fetch(`/api/payments/lipila/contribution/status/${encodeURIComponent(refId)}`, {
          cache: 'no-store',
        });
        const data = (await res.json().catch(() => ({}))) as {
          status?: string;
          verified?: boolean;
          failureReason?: string;
        };
        if (data.status === 'paid' && data.verified) {
          paidRef.current = true;
          setPhase('paid');
          void loadSummary();
          return;
        }
        if (data.status && data.status !== 'pending') {
          setPhase('failed');
          setErrorMsg(data.failureReason || `Payment ${data.status}.`);
        }
      } catch {
        // Keep polling gracefully
      }
    },
    [loadSummary]
  );

  useEffect(() => {
    if (phase !== 'awaiting' || !paymentRef || paidRef.current) return;
    pollStartRef.current = Date.now();
    const pollId = window.setInterval(() => {
      void checkStatus(paymentRef);
    }, 4000);
    const tickId = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - pollStartRef.current) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, [phase, paymentRef, checkStatus]);

  const parsedLocal = Number(amountInput);
  const validLocal = Number.isFinite(parsedLocal) && parsedLocal > 0 ? parsedLocal : 0;
  const approxZmw = isZm ? validLocal : convertLocalToZmw(validLocal, selectedCountry);

  const handleSharePage = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Support Zedvevo',
          text: 'Support African music, creators, and platform growth on Zedvevo.',
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2600);
    } catch {
      // Non-fatal
    }
  };

  const handleCountryChange = (nextCode: string) => {
    const info = findCountryInfo(nextCode);
    setCountryCode(info.code);
    if (!isZambiaCountry(info.code)) setPayMethod('card');
    const newAmount = convertZmwToLocal(Math.max(10, Math.round(approxZmw || 50)), info);
    setAmountInput(String(newAmount || 50));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (validLocal <= 0 || approxZmw < 1) {
      setErrorMsg('Please enter a valid contribution amount (minimum equivalent of K1 ZMW).');
      return;
    }
    const activeMode = isZm ? payMethod : 'card';
    if (activeMode === 'mobile_money' && !phoneNumber.trim()) {
      setErrorMsg('Enter your MTN, Airtel, or Zamtel Mobile Money number.');
      return;
    }
    if (activeMode === 'card' && (!supporterName.trim() || !cardEmail.trim().includes('@') || !cardPhone.trim())) {
      setErrorMsg('Enter your full name, valid email, and phone number for Visa / Mastercard checkout.');
      return;
    }

    setPhase('initiating');
    try {
      const detected = activeMode === 'mobile_money' ? detectZambianNetwork(phoneNumber) : null;
      const effectiveNetwork = detected || network;
      const res = await fetch('/api/payments/lipila/initiate-contribution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountLocal: validLocal,
          amountZmw: approxZmw,
          countryCode: selectedCountry.code,
          countryName: selectedCountry.name,
          currency: selectedCountry.currency,
          method: activeMode === 'card' ? 'Visa / Mastercard' : effectiveNetwork,
          phoneNumber: activeMode === 'mobile_money' ? phoneNumber.trim() : cardPhone.trim(),
          supporterName: supporterName.trim() || 'Supporter',
          supporterEmail:
            (activeMode === 'card' ? cardEmail.trim() : firebaseUser?.email || currentProfile?.contactEmail) ||
            undefined,
          city: activeMode === 'card' ? cardCity.trim() || undefined : undefined,
          message: message.trim() || undefined,
          userId: firebaseUser?.uid || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        paymentReference?: string;
        checkoutUrl?: string;
        merchantInstructions?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.paymentReference) {
        throw new Error(data.error || 'Could not start contribution payment.');
      }
      setPaymentRef(data.paymentReference);
      setCheckoutUrl(data.checkoutUrl || '');
      setInstructions(
        data.checkoutUrl
          ? 'Open the secure Lipila / ZynlePay card checkout below to enter your card number, expiry date (MM/YY), CVV, and OTP. Confirmation appears here in real time.'
          : data.merchantInstructions || data.message || 'Approve the Mobile Money prompt on your phone.'
      );
      setElapsedSec(0);
      paidRef.current = false;
      setPhase('awaiting');
    } catch (err) {
      setPhase('failed');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start contribution payment.');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#041127] via-[#071B3A] to-[#0A2245] text-white pb-36">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 space-y-6">
        {/* Hero */}
        <section className="rounded-3xl border border-[#4B92FF]/25 bg-gradient-to-br from-[#0A234B]/95 via-[#0F2F60]/90 to-[#071B3A]/95 p-6 sm:p-8 shadow-2xl space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-xl">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/35 text-rose-200 text-[11px] font-extrabold uppercase tracking-wider">
                <Heart className="w-3.5 h-3.5 fill-rose-300" /> Support Zedvevo
              </span>
              <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
                Contribute to African Music &amp; Creators
              </h1>
              <p className="text-sm text-blue-100/85 leading-relaxed">
                Support independent artists, new releases, and platform growth from anywhere in the world using Visa/Mastercard or Zambian Mobile Money.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSharePage()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-extrabold transition-colors shrink-0"
            >
              {shareCopied ? <Check className="w-4 h-4 text-emerald-300" /> : <Share2 className="w-4 h-4 text-[#7AB3FF]" />}
              {shareCopied ? 'Link Copied!' : 'Share Page'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
            <div className="inline-flex items-center gap-2 rounded-xl bg-[#071B3A]/75 border border-white/10 px-3 py-2 font-mono text-[11px] text-blue-100 max-w-full truncate">
              <span className="truncate">{shareUrl}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(shareUrl).then(() => {
                    setShareCopied(true);
                    setTimeout(() => setShareCopied(false), 2400);
                  });
                }}
                className="text-[#7AB3FF] hover:text-white shrink-0"
                title="Copy shareable link"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
            {summary && summary.totalCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-bold tabular-nums">
                <Sparkles className="w-3.5 h-3.5" />
                {summary.totalCount} supporters · K{summary.totalZmw.toLocaleString()} ZMW raised
              </span>
            )}
          </div>
        </section>

        {/* Form Card */}
        <section className="rounded-3xl border border-[#4B92FF]/30 bg-white/[0.06] backdrop-blur-2xl p-6 sm:p-8 shadow-2xl space-y-5">
          {phase === 'select' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-blue-100 mb-1.5">Country &amp; Currency</label>
                <div className="flex items-center gap-2 bg-[#071B3A]/85 border border-white/20 rounded-xl px-3.5 py-2.5">
                  <Globe className="w-4 h-4 text-[#6BA8FF] shrink-0" />
                  <select
                    value={selectedCountry.code}
                    onChange={(e) => handleCountryChange(e.target.value)}
                    className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none"
                  >
                    <optgroup label="African Countries" className="text-[#071B3A]">
                      {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'africa').map((c) => (
                        <option key={c.code} value={c.code} className="text-[#071B3A]">
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="International" className="text-[#071B3A]">
                      {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'international').map((c) => (
                        <option key={c.code} value={c.code} className="text-[#071B3A]">
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-blue-100 mb-1.5">
                  Contribution Amount ({selectedCountry.currency})
                </label>
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {QUICK_PRESETS_ZMW.map((zmw) => {
                    const localPreset = convertZmwToLocal(zmw, selectedCountry);
                    return (
                      <button
                        key={zmw}
                        type="button"
                        onClick={() => setAmountInput(String(localPreset))}
                        className="px-3 py-1.5 rounded-xl bg-[#071B3A]/80 hover:bg-[#236BCE]/35 border border-white/15 text-xs font-bold text-blue-100 tabular-nums"
                      >
                        {selectedCountry.symbol}
                        {localPreset}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-4 py-3 text-lg font-extrabold text-white tabular-nums focus:outline-none focus:border-[#4B92FF]"
                />
                {!isZm && validLocal > 0 && (
                  <p className="text-[11px] text-sky-200 mt-1 tabular-nums">
                    Processed securely as ≈ K{approxZmw.toLocaleString()} ZMW via Visa/Mastercard (your bank converts automatically).
                  </p>
                )}
              </div>

              {/* Payment Method */}
              <div className="grid grid-cols-2 gap-2.5">
                {isZm && (
                  <button
                    type="button"
                    onClick={() => setPayMethod('mobile_money')}
                    className={`px-3 py-3 rounded-xl text-xs font-extrabold border inline-flex items-center justify-center gap-1.5 ${
                      payMethod === 'mobile_money'
                        ? 'bg-[#236BCE] border-[#6BA8FF] text-white'
                        : 'bg-[#071B3A]/65 border-white/15 text-blue-100/80'
                    }`}
                  >
                    <Smartphone className="w-4 h-4" /> Mobile Money
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPayMethod('card')}
                  className={`px-3 py-3 rounded-xl text-xs font-extrabold border inline-flex items-center justify-center gap-1.5 ${
                    !isZm ? 'col-span-2 ' : ''
                  }${
                    payMethod === 'card' || !isZm
                      ? 'bg-[#236BCE] border-[#6BA8FF] text-white'
                      : 'bg-[#071B3A]/65 border-white/15 text-blue-100/80'
                  }`}
                >
                  <CreditCard className="w-4 h-4" /> Visa / Mastercard
                </button>
              </div>

              {isZm && payMethod === 'mobile_money' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {MOBILE_NETWORKS.map((net) => (
                      <button
                        key={net.name}
                        type="button"
                        onClick={() => setNetwork(net.name)}
                        className={`p-2.5 rounded-xl border text-left ${
                          network === net.name
                            ? 'bg-[#236BCE]/35 border-[#6BA8FF] text-white'
                            : 'bg-[#071B3A]/65 border-white/15 text-blue-100/80'
                        }`}
                      >
                        <p className="text-xs font-extrabold">{net.name.replace(' Mobile Money', '').replace(' Money', '')}</p>
                        <p className="text-[10px] text-blue-200/70">{net.hint}</p>
                      </button>
                    ))}
                  </div>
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
                    className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-4 py-3 text-sm text-white focus:outline-none focus:border-[#4B92FF]"
                  />
                  <input
                    type="text"
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="Your name (optional)"
                    className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-4 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="Cardholder full name"
                    className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
                  />
                  <input
                    type="email"
                    required
                    value={cardEmail}
                    onChange={(e) => setCardEmail(e.target.value)}
                    placeholder="Billing email address"
                    className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
                  />
                  <input
                    type="tel"
                    required
                    value={cardPhone}
                    onChange={(e) => setCardPhone(e.target.value)}
                    placeholder={`Phone (${selectedCountry.dialCode})`}
                    className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
                  />
                  <input
                    type="text"
                    value={cardCity}
                    onChange={(e) => setCardCity(e.target.value)}
                    placeholder="Billing city"
                    className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
                  />
                  <p className="sm:col-span-2 text-[11px] text-blue-100/80 bg-[#071B3A]/70 border border-[#4B92FF]/25 rounded-xl px-3 py-2">
                    For your security, <strong>card number, expiry date (MM/YY), CVV, and OTP</strong> are entered on Lipila / ZynlePay&apos;s encrypted checkout page—never collected or stored on Zedvevo.
                  </p>
                </div>
              )}

              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Short message of support (optional)"
                maxLength={200}
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              />

              {errorMsg && (
                <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-100 flex items-center gap-2">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#236BCE] to-[#3B82F6] hover:from-[#1D5BB3] hover:to-[#2563EB] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-xl transition-all"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                Contribute {validLocal > 0 ? formatLocalAmount(validLocal, selectedCountry) : ''}
              </button>
            </form>
          )}

          {phase === 'initiating' && (
            <div className="py-10 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-[#6BA8FF] animate-spin mx-auto" />
              <p className="font-bold text-sm text-white">Starting secure Lipila checkout...</p>
            </div>
          )}

          {phase === 'awaiting' && (
            <div className="py-6 text-center space-y-4">
              <RefreshCw className="w-9 h-9 text-amber-300 animate-spin mx-auto" />
              <h3 className="font-display text-xl font-extrabold text-white">
                {checkoutUrl ? 'Complete Your Card Payment' : 'Approve on Your Phone'}
              </h3>
              <p className="text-xs text-blue-100/85 max-w-md mx-auto leading-relaxed">{instructions}</p>
              {checkoutUrl && (
                <a
                  href={checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-extrabold text-xs shadow-lg"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Enter Card Number, Expiry &amp; CVV</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
              <p className="text-xs font-mono text-blue-200/75">
                Ref: {paymentRef} · Checking in real time ({elapsedSec}s)
              </p>
              <div className="flex flex-wrap gap-2 justify-center">
                <button
                  type="button"
                  onClick={() => void checkStatus(paymentRef)}
                  className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold"
                >
                  Check Now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhase('select');
                    setErrorMsg('');
                  }}
                  className="px-4 py-2 rounded-xl bg-white/5 border border-white/20 text-blue-100 text-xs font-semibold"
                >
                  New Attempt
                </button>
              </div>
            </div>
          )}

          {phase === 'paid' && (
            <div className="py-10 text-center space-y-4">
              <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
              <h3 className="font-display text-2xl font-extrabold text-white">Thank You for Supporting Zedvevo!</h3>
              <p className="text-sm text-blue-100/85">
                Your contribution of {formatLocalAmount(validLocal, selectedCountry)} was confirmed in real time.
              </p>
              <button
                type="button"
                onClick={() => {
                  paidRef.current = false;
                  setPhase('select');
                }}
                className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#041127] font-extrabold text-xs"
              >
                Make Another Contribution
              </button>
            </div>
          )}

          {phase === 'failed' && (
            <div className="py-8 text-center space-y-4">
              <XCircle className="w-12 h-12 text-rose-400 mx-auto" />
              <h3 className="font-display text-xl font-extrabold text-white">Contribution Not Completed</h3>
              <p className="text-xs text-rose-200 max-w-md mx-auto">{errorMsg}</p>
              <button
                type="button"
                onClick={() => {
                  setPhase('select');
                  setErrorMsg('');
                }}
                className="px-6 py-3 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-extrabold text-xs"
              >
                Try Again
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
