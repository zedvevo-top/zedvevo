import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Crown,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { ArtistMembershipRecord, MobileMoneyNetwork } from '../types';
import {
  initiateMembershipPaymentApi,
  pollMembershipPaymentStatusApi,
} from '../services/membershipService';
import { initiateLipilaCardPaymentApi } from '../services/auditLogService';
import {
  AFRICAN_AND_GLOBAL_COUNTRIES,
  ZAMBIA_COUNTRY,
  fetchDetectedCountryInfo,
  findCountryInfo,
  formatZmwWithLocal,
  isZambiaCountry,
} from '../utils/africanCountries';

const MOBILE_NETWORKS: Array<{ name: MobileMoneyNetwork; hint: string }> = [
  { name: 'MTN Mobile Money', hint: '096 / 076' },
  { name: 'Airtel Money', hint: '097 / 077' },
  { name: 'Zamtel Money', hint: '095 / 075' },
];

interface MembershipPaymentModalProps {
  feeZmw: number;
  displayName?: string;
  onActivated: (membership: ArtistMembershipRecord | null) => void;
  onClose: () => void;
}

export const MembershipPaymentModal: React.FC<MembershipPaymentModalProps> = ({
  feeZmw,
  displayName,
  onActivated,
  onClose,
}) => {
  const [countryCode, setCountryCode] = useState<string>(ZAMBIA_COUNTRY.code);
  const [payMethod, setPayMethod] = useState<'mobile_money' | 'card'>('mobile_money');
  const [network, setNetwork] = useState<MobileMoneyNetwork>('MTN Mobile Money');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [cardHolderName, setCardHolderName] = useState(displayName || '');
  const [cardEmail, setCardEmail] = useState('');
  const [cardPhone, setCardPhone] = useState('');
  const [cardCity, setCardCity] = useState('');
  const [phase, setPhase] = useState<'select' | 'initiating' | 'awaiting' | 'paid' | 'failed'>('select');
  const [paymentRef, setPaymentRef] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [instructions, setInstructions] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const pollStartRef = useRef<number>(0);
  const failCountRef = useRef<number>(0);
  const activatedRef = useRef<boolean>(false);

  const selectedCountry = findCountryInfo(countryCode);
  const isZm = isZambiaCountry(selectedCountry.code);

  useEffect(() => {
    void fetchDetectedCountryInfo().then((info) => {
      setCountryCode(info.code);
      if (!isZambiaCountry(info.code)) {
        setPayMethod('card');
      }
    });
  }, []);

  useEffect(() => {
    if (!isZm && payMethod !== 'card') {
      setPayMethod('card');
    }
  }, [isZm, payMethod]);

  const checkStatus = useCallback(
    async (refId: string) => {
      if (!refId || activatedRef.current) return;
      try {
        const res = await pollMembershipPaymentStatusApi(refId);
        if (res.status === 'paid' && res.verified) {
          activatedRef.current = true;
          setPhase('paid');
          onActivated(res.membership || null);
          return;
        }
        if (res.status !== 'pending') {
          setPhase('failed');
          setErrorMsg(res.failureReason || `Payment ${res.status}. Please try again.`);
          return;
        }
        if (res.gatewayLookupFailed) {
          failCountRef.current += 1;
          if (failCountRef.current >= 10) {
            setPhase('failed');
            setErrorMsg('Unable to confirm payment status with payment gateway right now.');
            return;
          }
        } else {
          failCountRef.current = 0;
        }
        if (pollStartRef.current && Date.now() - pollStartRef.current > 240_000) {
          setPhase('failed');
          setErrorMsg('Payment timed out before approval. No membership was charged.');
        }
      } catch {
        failCountRef.current += 1;
      }
    },
    [onActivated]
  );

  useEffect(() => {
    if (phase !== 'awaiting' || !paymentRef) return;
    pollStartRef.current = Date.now();
    const pollId = window.setInterval(() => {
      void checkStatus(paymentRef);
    }, 3500);
    const tickId = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - pollStartRef.current) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, [phase, paymentRef, checkStatus]);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const activeMode = isZm ? payMethod : 'card';

    if (activeMode === 'mobile_money' && !phoneNumber.trim()) {
      setErrorMsg('Enter your MTN, Airtel, or Zamtel Mobile Money number.');
      return;
    }
    if (activeMode === 'card') {
      if (!cardHolderName.trim() || !cardEmail.trim().includes('@') || !cardPhone.trim()) {
        setErrorMsg('Enter your full name, valid email, and phone number for Visa/Mastercard checkout.');
        return;
      }
    }
    setPhase('initiating');
    try {
      if (activeMode === 'card') {
        const res = await initiateLipilaCardPaymentApi({
          purpose: 'membership',
          title: '1-Year Artist Membership',
          countryCode: selectedCountry.code,
          countryName: selectedCountry.name,
          currency: selectedCountry.currency,
          customerName: cardHolderName.trim(),
          customerEmail: cardEmail.trim(),
          phoneNumber: cardPhone.trim(),
          city: cardCity.trim() || undefined,
        });
        setPaymentRef(res.paymentReference);
        setCheckoutUrl(res.checkoutUrl || '');
        setInstructions(
          res.checkoutUrl
            ? 'Open the secure Lipila / ZynlePay card checkout below to enter your card number, expiry date (MM/YY), CVV, and OTP. Membership activates automatically once confirmed.'
            : res.message || 'Complete your card payment to activate your membership.'
        );
        setElapsedSec(0);
        failCountRef.current = 0;
        setPhase('awaiting');
        return;
      }

      const res = await initiateMembershipPaymentApi({
        phoneNumber: phoneNumber.trim(),
        method: network,
        displayName,
      });
      if (!res.paymentReference) {
        throw new Error('Missing payment reference from gateway.');
      }
      setPaymentRef(res.paymentReference);
      setCheckoutUrl('');
      setInstructions(res.merchantInstructions || res.message || 'Approve the Mobile Money prompt on your phone.');
      setElapsedSec(0);
      failCountRef.current = 0;
      setPhase('awaiting');
    } catch (err) {
      setPhase('failed');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start membership payment.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#071B3A]/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-[#DCE6F2]">
        <div className="bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#236BCE] p-6 text-white relative">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close membership checkout"
            className="absolute top-4 right-4 text-white/75 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-300 mb-2">
            <Crown className="w-4 h-4" /> 1-Year Artist Membership
          </div>
          <h3 className="font-display text-2xl font-extrabold">
            K{feeZmw} <span className="text-sm font-semibold text-white/80">/ 1 Year</span>
          </h3>
          {!isZm && (
            <p className="text-[11px] font-semibold text-sky-200 mt-0.5 tabular-nums">
              {formatZmwWithLocal(feeZmw, selectedCountry)}
            </p>
          )}
          <div className="mt-3 grid grid-cols-1 gap-1.5 text-xs text-white/90">
            <span className="inline-flex items-center gap-2">
              <Upload className="w-3.5 h-3.5 text-emerald-300 shrink-0" /> Free song &amp; video uploads for 1 year
            </span>
            <span className="inline-flex items-center gap-2">
              <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" /> Free promotion across Zedvevo
            </span>
            <span className="inline-flex items-center gap-2">
              <ImageIcon className="w-3.5 h-3.5 text-sky-300 shrink-0" /> 3 Free artworks for your projects
            </span>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {phase === 'select' && (
            <form onSubmit={handlePay} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#071B3A] mb-1">
                  Country &amp; Currency
                </label>
                <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2">
                  <Globe className="w-4 h-4 text-[#236BCE] shrink-0" />
                  <select
                    value={selectedCountry.code}
                    onChange={(e) => {
                      const info = findCountryInfo(e.target.value);
                      setCountryCode(info.code);
                      if (!isZambiaCountry(info.code)) setPayMethod('card');
                    }}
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
                  <div className="grid grid-cols-1 gap-2">
                    {MOBILE_NETWORKS.map((m) => (
                      <button
                        key={m.name}
                        type="button"
                        onClick={() => setNetwork(m.name)}
                        className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                          network === m.name
                            ? 'bg-[#EDF3FC] border-[#236BCE] text-[#071B3A]'
                            : 'bg-[#F5F7FA] border-[#DCE6F2] text-[#5A6B82]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Smartphone className="w-4 h-4 text-[#236BCE]" /> {m.name}
                        </span>
                        <span className="text-[11px] font-semibold opacity-75">{m.hint}</span>
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#071B3A] mb-1">
                      Mobile Money Number
                    </label>
                    <input
                      type="tel"
                      required
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="e.g. 0971234567"
                      className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-sm text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                    />
                  </div>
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
                    value={cardHolderName}
                    onChange={(e) => setCardHolderName(e.target.value)}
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
                {isZm && payMethod === 'mobile_money'
                  ? `Pay K${feeZmw} via Mobile Money`
                  : `Pay K${feeZmw} via Visa / Mastercard`}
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
              <p className="text-xs text-[#5A6B82]">Please keep this window open.</p>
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
                {checkoutUrl ? 'Complete Card Checkout' : 'Approve on Your Phone'}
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
                Auto-detecting payment... ({elapsedSec}s)
              </p>
              <div className="flex gap-2 justify-center pt-2">
                <button
                  type="button"
                  onClick={() => void checkStatus(paymentRef)}
                  className="px-4 py-2 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold hover:bg-[#DCEAFE]"
                >
                  Check Now
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#F5F7FA] text-[#5A6B82] text-xs font-bold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {phase === 'paid' && (
            <div className="py-6 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <h4 className="font-display font-extrabold text-lg text-[#071B3A]">
                1-Year Membership Activated!
              </h4>
              <p className="text-xs text-[#5A6B82]">
                You can now upload songs &amp; videos free for 1 year, enjoy free promotion, and claim 3 free artworks for your projects.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-2xl text-sm"
              >
                Start Uploading Free
              </button>
            </div>
          )}

          {phase === 'failed' && (
            <div className="py-5 text-center space-y-3">
              <XCircle className="w-11 h-11 text-rose-600 mx-auto" />
              <h4 className="font-bold text-base text-[#071B3A]">Payment Cancelled / Failed</h4>
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {errorMsg || 'Your payment was not completed.'}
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
