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
  ensureCountryCode,
  findCountryInfo,
  formatLocalAmount,
  isZambiaCountry,
} from '../utils/africanCountries';
import { MobileMoneyPhoneInput } from './MobileMoneyPhoneInput';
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
      const presetLocal = convertZmwToLocal(50, info);
      setAmountInput(String(presetLocal || 50));
    });
  }, [loadSummary]);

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
    const activeMode = payMethod;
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
          phoneNumber:
            activeMode === 'mobile_money'
              ? ensureCountryCode(phoneNumber, selectedCountry).formatted
              : ensureCountryCode(cardPhone, selectedCountry).formatted || cardPhone.trim(),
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
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-[#11111A] rounded-3xl shadow-2xl border border-white/15 text-white">
        <div className="zed-discover-gradient p-6 text-white relative">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contribute dialog"
            className="absolute top-4 right-4 text-white/80 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#C8F900] mb-1.5">
            <Heart className="w-4 h-4 fill-[#C8F900]" /> Support Zedvevo
          </div>
          <h3 className="font-display text-2xl font-extrabold">Contribute in Real Time</h3>
          <p className="text-xs text-white/85 mt-1">
            Enter any custom amount to support African music, creators, and platform growth.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {summary && summary.totalCount > 0 ? (
              <p className="text-[11px] font-bold text-[#C8F900] tabular-nums">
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
              className="inline-flex items-center gap-1.5 rounded-full bg-black/35 hover:bg-black/55 border border-white/20 px-3 py-1 text-[11px] font-bold text-white transition-colors"
            >
              {linkCopied ? <Check className="w-3.5 h-3.5 text-[#C8F900]" /> : <Share2 className="w-3.5 h-3.5" />}
              {linkCopied ? 'Link Copied' : 'Share /contribute'}
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {phase === 'select' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">
                  Country &amp; Currency
                </label>
                <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2">
                  <Globe className="w-4 h-4 text-[#C8F900] shrink-0" />
                  <select
                    value={selectedCountry.code}
                    onChange={(e) => handleCountryChange(e.target.value)}
                    className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none"
                  >
                    <optgroup label="African Countries" className="bg-[#151520] text-white">
                      {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'africa').map((c) => (
                        <option key={c.code} value={c.code} className="bg-[#151520] text-white">
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="International" className="bg-[#151520] text-white">
                      {AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.region === 'international').map((c) => (
                        <option key={c.code} value={c.code} className="bg-[#151520] text-white">
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1.5">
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
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors ${
                          active
                            ? 'zed-btn-icon'
                            : 'bg-[#151520] text-zinc-300 border-white/10 hover:border-[#A855F7]/60'
                        }`}
                      >
                        {selectedCountry.symbol}
                        {localVal.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5">
                  <span className="text-sm font-extrabold text-[#C8F900]">{selectedCountry.symbol}</span>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Enter amount"
                    className="w-full bg-transparent text-base font-extrabold text-white focus:outline-none tabular-nums"
                  />
                  <span className="text-xs font-bold text-zinc-400">{selectedCountry.currency}</span>
                </div>
                {!isZm && validLocal > 0 && (
                  <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                    Approx. K{approxZmw.toLocaleString()} ZMW equivalent
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1.5">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethod('mobile_money')}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      payMethod === 'mobile_money'
                        ? 'bg-[#C8F900]/15 border-[#C8F900] text-white'
                        : 'bg-[#151520] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-4 h-4 text-[#C8F900]" /> Mobile Money
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod('card')}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      payMethod === 'card'
                        ? 'bg-[#C8F900]/15 border-[#C8F900] text-white'
                        : 'bg-[#151520] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    <CreditCard className="w-4 h-4 text-[#D946EF]" /> Visa / Mastercard
                  </button>
                </div>
              </div>

              {payMethod === 'mobile_money' && (
                <>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MOBILE_NETWORKS.map((m) => (
                      <button
                        key={m.name}
                        type="button"
                        onClick={() => setNetwork(m.name)}
                        className={`px-2 py-2 rounded-xl border text-[11px] font-bold transition-colors ${
                          network === m.name
                            ? 'zed-btn-icon'
                            : 'bg-[#151520] text-zinc-400 border-white/10 hover:text-white'
                        }`}
                      >
                        {m.name.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                  <MobileMoneyPhoneInput
                    value={phoneNumber}
                    onChange={setPhoneNumber}
                    countryCode={selectedCountry.code}
                    onCountryChange={(c) => setCountryCode(c.code)}
                    onNetworkDetected={(net) => setNetwork(net)}
                    required
                  />
                </>
              )}

              {payMethod === 'card' && (
                <div className="space-y-2.5 bg-[#151520] border border-white/10 rounded-2xl p-3.5">
                  <p className="text-[11px] font-extrabold text-white">
                    Cardholder &amp; Billing Details
                  </p>
                  <input
                    type="text"
                    required
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="Cardholder full name"
                    className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <input
                    type="email"
                    required
                    value={cardEmail}
                    onChange={(e) => setCardEmail(e.target.value)}
                    placeholder="Billing email address"
                    className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="tel"
                      required
                      value={cardPhone}
                      onChange={(e) => setCardPhone(e.target.value)}
                      placeholder={`Phone (${selectedCountry.dialCode})`}
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                    <input
                      type="text"
                      value={cardCity}
                      onChange={(e) => setCardCity(e.target.value)}
                      placeholder="Billing city"
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <p className="text-[10px] text-zinc-400 leading-snug">
                    For your security, <strong className="text-zinc-200">card number, expiry date (MM/YY), CVV, and OTP</strong> are entered on Lipila / ZynlePay&apos;s encrypted checkout page—never entered on or stored by Zedvevo.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2">
                {payMethod === 'mobile_money' && (
                  <input
                    type="text"
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="Your name (optional)"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                )}
                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Short message of support (optional)"
                  maxLength={200}
                  className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>

              {errorMsg && (
                <p className="text-xs font-semibold text-rose-200 bg-rose-500/15 border border-rose-400/35 rounded-xl px-3 py-2">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                className="w-full zed-btn-icon font-extrabold py-3.5 rounded-full text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-[#FACC15]" />
                Contribute {validLocal > 0 ? formatLocalAmount(validLocal, selectedCountry) : ''}
              </button>
            </form>
          )}

          {phase === 'initiating' && (
            <div className="py-8 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-[#C8F900] animate-spin mx-auto" />
              <p className="font-bold text-sm text-white">
                {payMethod === 'mobile_money'
                  ? 'Sending Mobile Money Prompt...'
                  : 'Opening Secure Visa / Mastercard Checkout...'}
              </p>
            </div>
          )}

          {phase === 'awaiting' && (
            <div className="py-4 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[#C8F900]/15 border border-[#C8F900]/30 flex items-center justify-center mx-auto">
                {checkoutUrl ? (
                  <CreditCard className="w-6 h-6 text-[#C8F900] animate-pulse" />
                ) : (
                  <Smartphone className="w-6 h-6 text-[#C8F900] animate-pulse" />
                )}
              </div>
              <h4 className="font-bold text-base text-white">
                {checkoutUrl ? 'Complete Card Payment' : 'Approve on Your Phone'}
              </h4>
              <p className="text-xs text-zinc-400">{instructions}</p>
              {checkoutUrl && (
                <a
                  href={checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full zed-btn-gold font-extrabold py-3 px-3 rounded-full text-xs"
                >
                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  <span>Enter Card Number, Expiry &amp; CVV</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}
              <p className="text-[11px] font-bold text-[#FACC15] tabular-nums">
                Waiting for confirmation... ({elapsedSec}s)
              </p>
              <div className="flex gap-2 justify-center pt-1">
                <button
                  type="button"
                  onClick={() => void checkStatus(paymentRef)}
                  className="px-4 py-2 rounded-full zed-btn-icon text-xs font-extrabold"
                >
                  Check Now
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full bg-[#151520] border border-white/15 text-zinc-300 text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {phase === 'paid' && (
            <div className="py-6 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
              <h4 className="font-display font-extrabold text-lg text-white">
                Thank You for Contributing!
              </h4>
              <p className="text-xs text-zinc-400">
                Your contribution of {formatLocalAmount(validLocal, selectedCountry)} was confirmed in real time.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full zed-btn-icon font-extrabold py-3 rounded-full text-sm"
              >
                Done
              </button>
            </div>
          )}

          {phase === 'failed' && (
            <div className="py-5 text-center space-y-3">
              <XCircle className="w-11 h-11 text-rose-400 mx-auto" />
              <h4 className="font-bold text-base text-white">Contribution Not Completed</h4>
              <p className="text-xs text-rose-200 bg-rose-500/15 border border-rose-400/35 rounded-xl px-3 py-2">
                {errorMsg || 'The payment could not be completed.'}
              </p>
              <div className="flex gap-2 justify-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setPhase('select');
                  }}
                  className="px-4 py-2.5 rounded-full zed-btn-gold text-xs font-extrabold"
                >
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-full bg-[#151520] border border-white/15 text-zinc-300 text-xs font-bold"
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
