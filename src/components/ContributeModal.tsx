import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Globe,
  Heart,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import type { MobileMoneyNetwork } from '../types';
import {
  AFRICAN_AND_GLOBAL_COUNTRIES,
  ZAMBIA_COUNTRY,
  convertLocalToZmw,
  convertZmwToLocal,
  fetchDetectedCountryInfo,
  findCountryInfo,
  formatLocalAmount,
  isZambiaCountry,
} from '../utils/africanCountries';
import { useZedvevo } from '../context/ZedvevoContext';

const MOBILE_NETWORKS: Array<{ name: MobileMoneyNetwork; hint: string }> = [
  { name: 'MTN Mobile Money', hint: '096 / 076' },
  { name: 'Airtel Money', hint: '097 / 077' },
  { name: 'Zamtel Money', hint: '095 / 075' },
];

const QUICK_PRESETS_ZMW = [20, 50, 100, 250, 500];

interface ContributeModalProps {
  onClose: () => void;
}

export const ContributeModal: React.FC<ContributeModalProps> = ({ onClose }) => {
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
  const [linkCopied, setLinkCopied] = useState(false);

  const pollStartRef = useRef(0);
  const failCountRef = useRef(0);
  const paidRef = useRef(false);

  const selectedCountry = findCountryInfo(countryCode);
  const isZm = isZambiaCountry(selectedCountry.code);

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
      // Optional live total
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

  // Enforce payment method rule: outside Zambia, ALWAYS Visa / Mastercard
  useEffect(() => {
    if (!isZm && payMethod !== 'card') {
      setPayMethod('card');
    }
  }, [isZm, payMethod]);

  const numericLocal = Number(amountInput);
  const validLocal = Number.isFinite(numericLocal) && numericLocal > 0 ? numericLocal : 0;
  const approxZmw = isZm ? validLocal : convertLocalToZmw(validLocal, selectedCountry);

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
          gatewayLookupFailed?: boolean;
        };
        if (data.status === 'paid' && data.verified) {
          paidRef.current = true;
          setPhase('paid');
          void loadSummary();
          return;
        }
        if (data.status && data.status !== 'pending') {
          setPhase('failed');
          setErrorMsg(data.failureReason || `Contribution ${data.status}.`);
          return;
        }
        if (data.gatewayLookupFailed) {
          failCountRef.current += 1;
          if (failCountRef.current >= 10) {
            setPhase('failed');
            setErrorMsg('Unable to confirm payment status right now. If charged, please check again in a moment.');
          }
        } else {
          failCountRef.current = 0;
        }
        if (pollStartRef.current && Date.now() - pollStartRef.current > 240_000) {
          setPhase('failed');
          setErrorMsg('Payment confirmation timed out before approval.');
        }
      } catch {
        failCountRef.current += 1;
      }
    },
    [loadSummary]
  );

  useEffect(() => {
    if (phase !== 'awaiting' || !paymentRef) return;
    pollStartRef.current = Date.now();
    const pollId = window.setInterval(() => void checkStatus(paymentRef), 3500);
    const tickId = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - pollStartRef.current) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, [phase, paymentRef, checkStatus]);

  const handleCountryChange = (nextCode: string) => {
    const info = findCountryInfo(nextCode);
    setCountryCode(info.code);
    if (!isZambiaCountry(info.code)) {
      setPayMethod('card');
    }
    const newAmount = convertZmwToLocal(approxZmw > 0 ? approxZmw : 50, info);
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
    if (activeMode === 'card') {
      if (!supporterName.trim() || !cardEmail.trim().includes('@') || !cardPhone.trim()) {
        setErrorMsg('Enter your full name, valid email, and phone number for Visa/Mastercard checkout.');
        return;
      }
    }

    setPhase('initiating');
    try {
      const res = await fetch('/api/payments/lipila/initiate-contribution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountLocal: validLocal,
          amountZmw: approxZmw,
          countryCode: selectedCountry.code,
          countryName: selectedCountry.name,
          currency: selectedCountry.currency,
          method: activeMode === 'card' ? 'Visa / Mastercard' : network,
          phoneNumber: activeMode === 'mobile_money' ? phoneNumber.trim() : cardPhone.trim(),
          supporterName: supporterName.trim() || 'Supporter',
          supporterEmail: (activeMode === 'card' ? cardEmail.trim() : firebaseUser?.email || currentProfile?.contactEmail) || undefined,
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
      failCountRef.current = 0;
      setPhase('awaiting');
    } catch (err) {
      setPhase('failed');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start contribution payment.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#071B3A]/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-[#DCE6F2]">
        <div className="bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#236BCE] p-6 text-white relative">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contribute dialog"
            className="absolute top-4 right-4 text-white/75 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-rose-300 mb-1.5">
            <Heart className="w-4 h-4 fill-rose-300" /> Support Zedvevo
          </div>
          <h3 className="font-display text-2xl font-extrabold">Contribute in Real Time</h3>
          <p className="text-xs text-white/85 mt-1">
            Enter any custom amount to support African music, creators, and platform growth.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {summary && summary.totalCount > 0 ? (
              <p className="text-[11px] font-bold text-emerald-200 tabular-nums">
                {summary.totalCount} supporters · K{summary.totalZmw.toLocaleString()} ZMW raised
              </p>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={async () => {
                const url = `${window.location.origin}/contribute`;
                try {
                  await navigator.clipboard.writeText(url);
                  setLinkCopied(true);
                  window.setTimeout(() => setLinkCopied(false), 2000);
                } catch {
                  // Ignore clipboard errors
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[11px] font-bold text-white transition-colors"
            >
              {linkCopied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Share2 className="w-3.5 h-3.5" />}
              {linkCopied ? 'Link Copied' : 'Share /contribute'}
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {phase === 'select' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#071B3A] mb-1">
                  Country &amp; Currency
                </label>
                <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2">
                  <Globe className="w-4 h-4 text-[#236BCE] shrink-0" />
                  <select
                    value={selectedCountry.code}
                    onChange={(e) => handleCountryChange(e.target.value)}
                    className="w-full bg-transparent text-xs font-semibold text-[#142238] focus:outline-none"
                  >
                    <optgroup label="African Countries">
                      {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'africa').map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="International">
                      {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'international').map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#071B3A] mb-1.5">
                  Custom Amount ({selectedCountry.currency})
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {QUICK_PRESETS_ZMW.map((zmw) => {
                    const localVal = convertZmwToLocal(zmw, selectedCountry);
                    const active = Math.abs(validLocal - localVal) < 0.01;
                    return (
                      <button
                        key={zmw}
                        type="button"
                        onClick={() => setAmountInput(String(localVal))}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                          active
                            ? 'bg-[#071B3A] text-white border-[#071B3A]'
                            : 'bg-[#F5F7FA] text-[#071B3A] border-[#DCE6F2] hover:border-[#236BCE]'
                        }`}
                      >
                        {selectedCountry.symbol}
                        {localVal.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5">
                  <span className="text-sm font-extrabold text-[#236BCE]">{selectedCountry.symbol}</span>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Enter amount"
                    className="w-full bg-transparent text-base font-extrabold text-[#071B3A] focus:outline-none tabular-nums"
                  />
                  <span className="text-xs font-bold text-[#5A6B82]">{selectedCountry.currency}</span>
                </div>
                {!isZm && validLocal > 0 && (
                  <p className="mt-1 text-[11px] text-[#5A6B82] tabular-nums">
                    Approx. K{approxZmw.toLocaleString()} ZMW equivalent
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-[#071B3A] mb-1.5">
                  Payment Method
                </label>
                {isZm ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPayMethod('mobile_money')}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        payMethod === 'mobile_money'
                          ? 'bg-[#EDF3FC] border-[#236BCE] text-[#071B3A]'
                          : 'bg-[#F5F7FA] border-[#DCE6F2] text-[#5A6B82]'
                      }`}
                    >
                      <Smartphone className="w-4 h-4 text-[#236BCE]" /> Mobile Money
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayMethod('card')}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        payMethod === 'card'
                          ? 'bg-[#EDF3FC] border-[#236BCE] text-[#071B3A]'
                          : 'bg-[#F5F7FA] border-[#DCE6F2] text-[#5A6B82]'
                      }`}
                    >
                      <CreditCard className="w-4 h-4 text-[#236BCE]" /> Visa / Mastercard
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl border border-[#236BCE] bg-[#EDF3FC] text-xs font-bold text-[#071B3A] flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#236BCE] shrink-0" />
                    Visa / Mastercard (Required outside Zambia)
                  </div>
                )}
              </div>

              {isZm && payMethod === 'mobile_money' && (
                <>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MOBILE_NETWORKS.map((m) => (
                      <button
                        key={m.name}
                        type="button"
                        onClick={() => setNetwork(m.name)}
                        className={`px-2 py-2 rounded-xl border text-[11px] font-bold transition-colors ${
                          network === m.name
                            ? 'bg-[#071B3A] text-white border-[#071B3A]'
                            : 'bg-[#F5F7FA] text-[#5A6B82] border-[#DCE6F2]'
                        }`}
                      >
                        {m.name.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                  <input
                    type="tel"
                    required
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="Mobile Money number (e.g. 0971234567)"
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                  />
                </>
              )}

              {(!isZm || payMethod === 'card') && (
                <div className="space-y-2.5 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3.5">
                  <p className="text-[11px] font-extrabold text-[#071B3A]">
                    Cardholder &amp; Billing Details
                  </p>
                  <input
                    type="text"
                    required
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="Cardholder full name"
                    className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                  />
                  <input
                    type="email"
                    required
                    value={cardEmail}
                    onChange={(e) => setCardEmail(e.target.value)}
                    placeholder="Billing email address"
                    className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="tel"
                      required
                      value={cardPhone}
                      onChange={(e) => setCardPhone(e.target.value)}
                      placeholder={`Phone (${selectedCountry.dialCode})`}
                      className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                    />
                    <input
                      type="text"
                      value={cardCity}
                      onChange={(e) => setCardCity(e.target.value)}
                      placeholder="Billing city"
                      className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                    />
                  </div>
                  <p className="text-[10px] text-[#5A6B82] leading-snug">
                    For your security, <strong>card number, expiry date (MM/YY), CVV, and OTP</strong> are entered on Lipila / ZynlePay&apos;s encrypted checkout page—never entered on or stored by Zedvevo.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2">
                {isZm && payMethod === 'mobile_money' && (
                  <input
                    type="text"
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="Your name (optional)"
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2 text-xs text-[#142238] focus:outline-none"
                  />
                )}
                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Short message of support (optional)"
                  maxLength={200}
                  className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2 text-xs text-[#142238] focus:outline-none"
                />
              </div>

              {errorMsg && (
                <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                className="w-full bg-[#071B3A] hover:bg-[#102D52] text-white font-extrabold py-3.5 rounded-2xl text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                Contribute {validLocal > 0 ? formatLocalAmount(validLocal, selectedCountry) : ''}
              </button>
            </form>
          )}

          {phase === 'initiating' && (
            <div className="py-8 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-[#236BCE] animate-spin mx-auto" />
              <p className="font-bold text-sm text-[#071B3A]">
                {isZm && payMethod === 'mobile_money'
                  ? 'Sending Mobile Money Prompt...'
                  : 'Opening Secure Visa / Mastercard Checkout...'}
              </p>
            </div>
          )}

          {phase === 'awaiting' && (
            <div className="py-4 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[#EDF3FC] flex items-center justify-center mx-auto">
                {checkoutUrl ? (
                  <CreditCard className="w-6 h-6 text-[#236BCE] animate-pulse" />
                ) : (
                  <Smartphone className="w-6 h-6 text-[#236BCE] animate-pulse" />
                )}
              </div>
              <h4 className="font-bold text-base text-[#071B3A]">
                {checkoutUrl ? 'Complete Card Payment' : 'Approve on Your Phone'}
              </h4>
              <p className="text-xs text-[#5A6B82]">{instructions}</p>
              {checkoutUrl && (
                <a
                  href={checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-extrabold py-3 px-3 rounded-2xl text-xs"
                >
                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  <span>Enter Card Number, Expiry &amp; CVV</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}
              <p className="text-[11px] font-bold text-[#236BCE] tabular-nums">
                Waiting for confirmation... ({elapsedSec}s)
              </p>
              <div className="flex gap-2 justify-center pt-1">
                <button
                  type="button"
                  onClick={() => void checkStatus(paymentRef)}
                  className="px-4 py-2 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold"
                >
                  Check Now
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#F5F7FA] text-[#5A6B82] text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {phase === 'paid' && (
            <div className="py-6 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <h4 className="font-display font-extrabold text-lg text-[#071B3A]">
                Thank You for Contributing!
              </h4>
              <p className="text-xs text-[#5A6B82]">
                Your contribution of {formatLocalAmount(validLocal, selectedCountry)} was confirmed in real time.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-2xl text-sm"
              >
                Done
              </button>
            </div>
          )}

          {phase === 'failed' && (
            <div className="py-5 text-center space-y-3">
              <XCircle className="w-11 h-11 text-rose-600 mx-auto" />
              <h4 className="font-bold text-base text-[#071B3A]">Contribution Not Completed</h4>
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {errorMsg || 'The payment could not be completed.'}
              </p>
              <div className="flex gap-2 justify-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setPhase('select');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#071B3A] text-white text-xs font-bold"
                >
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-[#F5F7FA] text-[#5A6B82] text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
