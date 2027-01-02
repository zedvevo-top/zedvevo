import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  Smartphone,
  RefreshCw,
  ShieldCheck,
  Clock,
  XCircle,
  WifiOff,
  CreditCard,
  ExternalLink,
  Globe,
  Loader2,
  UploadCloud,
} from 'lucide-react';
import { useZedvevo, getEffectiveUploadFee } from '../context/ZedvevoContext';
import { MobileMoneyNetwork } from '../types';
import {
  initiateLipilaUploadPaymentApi,
  pollLipilaPaymentStatusApi,
} from '../services/uploadService';
import { initiateLipilaCardPaymentApi } from '../services/auditLogService';
import {
  AFRICAN_AND_GLOBAL_COUNTRIES,
  ZAMBIA_COUNTRY,
  ensureCountryCode,
  fetchDetectedCountryInfo,
  findCountryInfo,
  formatZmwWithLocal,
  isZambiaCountry,
} from '../utils/africanCountries';
import { MobileMoneyPhoneInput } from './MobileMoneyPhoneInput';

export interface VerifiedUploadPaymentProof {
  uploadAuthToken: string;
  paymentReference: string;
  providerTransactionId: string;
  uploadId: string;
  network: MobileMoneyNetwork;
  phoneNumber: string;
  amount: number;
}

export interface FailedUploadPaymentInfo {
  uploadId: string;
  uploadType: 'song' | 'video';
  paymentReference: string;
  status: 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
  reason: string;
}

export interface PaymentUploadProgressState {
  submitting: boolean;
  progress: number;
  stepLabel: string;
  statusMsg: {
    type: 'warning' | 'success';
    text: string;
    canRetry?: boolean;
  } | null;
  onCancelUpload?: () => void;
  onRetryUpload?: () => void;
  onClose?: () => void;
}

interface PaymentModalProps {
  uploadType: 'song' | 'video';
  uploadId: string;
  title: string;
  preVerifiedProof?: VerifiedUploadPaymentProof | null;
  uploadProgress?: PaymentUploadProgressState | null;
  onVerified: (proof: VerifiedUploadPaymentProof) => void;
  onFailed?: (info: FailedUploadPaymentInfo) => void;
  onCancel: () => void;
}

type MoMoNetwork = 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money';

const MOBILE_NETWORKS: Array<{ name: MoMoNetwork; hint: string }> = [
  { name: 'MTN Mobile Money', hint: '096 / 076' },
  { name: 'Airtel Money', hint: '097 / 077' },
  { name: 'Zamtel Money', hint: '095 / 075' },
];

export const PaymentModal: React.FC<PaymentModalProps> = ({
  uploadType,
  uploadId,
  title,
  preVerifiedProof,
  uploadProgress,
  onVerified,
  onFailed,
  onCancel,
}) => {
  const {
    firebaseUser,
    currentProfile,
    isAdmin,
    adminSettings,
    openAuthModal,
    integrationsStatus,
    createUploadRecord,
    createOrUpdateUploadPayment,
  } = useZedvevo();

  const activeFeeZmw = isAdmin ? 0 : getEffectiveUploadFee(adminSettings, uploadType);
  const isFreeUpload = isAdmin || activeFeeZmw <= 0;

  const [countryCode, setCountryCode] = useState<string>(ZAMBIA_COUNTRY.code);
  const [payMethod, setPayMethod] = useState<'mobile_money' | 'card'>('mobile_money');
  const [cardCheckoutUrl, setCardCheckoutUrl] = useState('');
  const [cardHolderName, setCardHolderName] = useState(currentProfile?.displayName || '');
  const [cardEmail, setCardEmail] = useState(firebaseUser?.email || '');
  const [cardPhone, setCardPhone] = useState(currentProfile?.contactPhone || '');
  const [cardCity, setCardCity] = useState(currentProfile?.city || '');
  const [network, setNetwork] = useState<MoMoNetwork>('MTN Mobile Money');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phase, setPhase] = useState<
    | 'select'
    | 'initiating'
    | 'awaiting_approval'
    | 'verified'
    | 'insufficient_funds'
    | 'failed'
    | 'network_error'
  >(preVerifiedProof ? 'verified' : 'select');

  const selectedCountry = findCountryInfo(countryCode);
  const isZm = isZambiaCountry(selectedCountry.code);
  const isCardMode = !isFreeUpload && payMethod === 'card';
  const effectiveMethod: MobileMoneyNetwork = isCardMode ? 'Visa / Mastercard' : network;
  const effectiveContact = isCardMode ? cardPhone.trim() || cardEmail.trim() : phoneNumber.trim();

  useEffect(() => {
    void fetchDetectedCountryInfo().then((info) => {
      setCountryCode(info.code);
    });
  }, []);

  const [paymentReference, setPaymentReference] = useState(preVerifiedProof?.paymentReference || '');
  const [merchantAccount, setMerchantAccount] = useState('');
  const [merchantInstructions, setMerchantInstructions] = useState('');
  const [providerTxId, setProviderTxId] = useState(preVerifiedProof?.providerTransactionId || '');
  const [errorDetail, setErrorDetail] = useState('');
  const [failedStatusKind, setFailedStatusKind] = useState<'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed'>('failed');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [pollElapsedSec, setPollElapsedSec] = useState(0);
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const verifiedNotifiedRef = useRef(false);
  const lastFailedNotifiedRef = useRef('');
  const pollStartRef = useRef<number>(0);
  const consecutiveLookupFailRef = useRef<number>(0);

  useEffect(() => {
    verifiedNotifiedRef.current = false;
    lastFailedNotifiedRef.current = '';
    consecutiveLookupFailRef.current = 0;
  }, [uploadId]);

  const notifyVerifiedOnce = useCallback(
    (proof: VerifiedUploadPaymentProof) => {
      if (verifiedNotifiedRef.current) return;
      verifiedNotifiedRef.current = true;
      setPhase('verified');
      onVerified(proof);
    },
    [onVerified]
  );

  const notifyFailedOnce = useCallback(
    (
      status: 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed',
      reason: string,
      refOverride?: string
    ) => {
      const ref = refOverride || paymentReference || '';
      const key = `${ref}:${status}`;
      if (lastFailedNotifiedRef.current === key) return;
      lastFailedNotifiedRef.current = key;
      onFailed?.({
        uploadId,
        uploadType,
        paymentReference: ref,
        status,
        reason,
      });
    },
    [onFailed, paymentReference, uploadId, uploadType]
  );

  const checkStatusOnce = useCallback(
    async (refToCheck: string) => {
      if (!refToCheck || verifiedNotifiedRef.current) return;
      setCheckingStatus(true);
      try {
        const statusRes = await pollLipilaPaymentStatusApi(refToCheck, {
          uploadId,
          uploadType,
          method: effectiveMethod,
          phoneNumber: effectiveContact,
        });
        if (statusRes.status === 'paid' && statusRes.uploadAuthToken) {
          const verifiedIso = statusRes.verifiedAt || new Date().toISOString();
          const txId = statusRes.providerTransactionId || refToCheck;
          setProviderTxId(txId);
          void createOrUpdateUploadPayment({
            uploadId,
            uploadType,
            title,
            paymentMethod: effectiveMethod,
            phoneNumber: effectiveContact,
            paymentReference: refToCheck,
            providerTransactionId: txId,
            amount: isFreeUpload ? 0 : Number(statusRes.amount ?? activeFeeZmw),
            status: 'paid',
            workflowStatus: 'PAYMENT_SUCCESSFUL',
            statusMessage: 'Verified via Lipila gateway.',
            uploadAuthProof: statusRes.uploadAuthToken,
            verifiedAt: verifiedIso,
          }).catch(() => {});

          notifyVerifiedOnce({
            uploadAuthToken: statusRes.uploadAuthToken,
            paymentReference: refToCheck,
            providerTransactionId: txId,
            uploadId,
            network: effectiveMethod,
            phoneNumber: effectiveContact,
            amount: isFreeUpload ? 0 : Number(statusRes.amount ?? activeFeeZmw),
          });
          return;
        }

        if (statusRes.status === 'insufficient_funds') {
          const reason =
            statusRes.failureReason ||
            statusRes.message ||
            statusRes.error ||
            'Your account has insufficient funds to complete this payment.';
          void createOrUpdateUploadPayment({
            uploadId,
            uploadType,
            title,
            paymentMethod: effectiveMethod,
            phoneNumber: effectiveContact,
            paymentReference: refToCheck,
            providerTransactionId: statusRes.providerTransactionId,
            status: 'insufficient_funds',
            workflowStatus: 'PAYMENT_FAILED',
            failureReason: reason,
            statusMessage: reason,
          }).catch(() => {});
          setFailedStatusKind('insufficient_funds');
          setPhase('insufficient_funds');
          setErrorDetail(reason);
          notifyFailedOnce('insufficient_funds', reason, refToCheck);
          return;
        }

        if (
          statusRes.status === 'failed' ||
          statusRes.status === 'declined' ||
          statusRes.status === 'cancelled' ||
          statusRes.status === 'timeout'
        ) {
          const reason =
            statusRes.failureReason ||
            statusRes.message ||
            statusRes.error ||
            (statusRes.status === 'cancelled'
              ? 'Payment was cancelled by the user.'
              : statusRes.status === 'timeout'
                ? 'Payment prompt expired or timed out.'
                : 'Payment was declined or rejected by the payment provider.');
          void createOrUpdateUploadPayment({
            uploadId,
            uploadType,
            title,
            paymentMethod: effectiveMethod,
            phoneNumber: effectiveContact,
            paymentReference: refToCheck,
            providerTransactionId: statusRes.providerTransactionId,
            status: statusRes.status,
            workflowStatus: 'PAYMENT_FAILED',
            failureReason: reason,
            statusMessage: reason,
          }).catch(() => {});
          setFailedStatusKind(statusRes.status);
          setPhase('failed');
          setErrorDetail(reason);
          notifyFailedOnce(statusRes.status, reason, refToCheck);
          return;
        }

        if (statusRes.expiredPrompt) {
          setPollTimedOut(true);
          setFailedStatusKind('timeout');
          setPhase('failed');
          const timeoutReason =
            statusRes.failureReason ||
            statusRes.message ||
            'Payment prompt timed out before confirmation. Tap Re-Check Status if you already approved it, or Retry Payment.';
          setErrorDetail(timeoutReason);
          void createOrUpdateUploadPayment({
            uploadId,
            uploadType,
            title,
            paymentMethod: effectiveMethod,
            phoneNumber: effectiveContact,
            paymentReference: refToCheck,
            providerTransactionId: statusRes.providerTransactionId,
            status: 'timeout',
            workflowStatus: 'PAYMENT_FAILED',
            failureReason: 'Payment prompt expired or timed out before confirmation.',
            statusMessage: 'Payment prompt expired or timed out before confirmation.',
          }).catch(() => {});
          notifyFailedOnce('timeout', timeoutReason, refToCheck);
          return;
        }

        if (statusRes.gatewayLookupFailed) {
          consecutiveLookupFailRef.current += 1;
          const isHardRejection =
            typeof statusRes.gatewayHttpStatus === 'number' &&
            statusRes.gatewayHttpStatus >= 400 &&
            statusRes.gatewayHttpStatus < 500 &&
            statusRes.gatewayHttpStatus !== 429;
          const failThreshold = isHardRejection ? 4 : 10;
          if (consecutiveLookupFailRef.current >= failThreshold) {
            const failReason =
              statusRes.failureReason ||
              statusRes.message ||
              'Payment could not be confirmed by Lipila. The upload has been cancelled — please retry payment.';
            setFailedStatusKind('failed');
            setPhase('failed');
            setErrorDetail(failReason);
            void createOrUpdateUploadPayment({
              uploadId,
              uploadType,
              title,
              paymentMethod: effectiveMethod,
              phoneNumber: effectiveContact,
              paymentReference: refToCheck,
              status: 'failed',
              workflowStatus: 'PAYMENT_FAILED',
              failureReason: failReason,
              statusMessage: failReason,
            }).catch(() => {});
            notifyFailedOnce('failed', failReason, refToCheck);
          }
        } else {
          consecutiveLookupFailRef.current = 0;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach payment verification server.';
        if (/network|fetch|timeout|offline/i.test(msg)) {
          setPhase('network_error');
          setFailedStatusKind('failed');
        } else {
          setPhase('failed');
          setFailedStatusKind('failed');
        }
        setErrorDetail(msg);
      } finally {
        setCheckingStatus(false);
      }
    },
    [uploadId, uploadType, title, effectiveMethod, effectiveContact, activeFeeZmw, isFreeUpload, createOrUpdateUploadPayment, notifyVerifiedOnce, notifyFailedOnce]
  );

  // Real-time SSE sync listener so webhook updates appear instantly across tabs/devices
  useEffect(() => {
    if (!paymentReference) return;
    const onPaymentSync = (ev: Event) => {
      const rec = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (!rec || rec.paymentReference !== paymentReference) return;
      const incomingStatus = String(rec.status || '');
      if (incomingStatus === 'paid') {
        void checkStatusOnce(paymentReference);
      } else if (
        ['insufficient_funds', 'failed', 'declined', 'cancelled', 'timeout'].includes(incomingStatus)
      ) {
        const reason = String(
          rec.failureReason || rec.statusMessage || 'Payment could not be completed.'
        );
        const typedStatus = incomingStatus as 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
        setFailedStatusKind(typedStatus);
        setErrorDetail(reason);
        setPhase(incomingStatus === 'insufficient_funds' ? 'insufficient_funds' : 'failed');
        notifyFailedOnce(typedStatus, reason, String(rec.paymentReference));
      }
    };
    window.addEventListener('zedvevo:payment-sync', onPaymentSync);
    return () => window.removeEventListener('zedvevo:payment-sync', onPaymentSync);
  }, [paymentReference, checkStatusOnce, notifyFailedOnce]);

  // Automatic fast polling while awaiting approval (with 3-min MoMo / 5-min Card timeout guard + focus re-check)
  useEffect(() => {
    if (phase !== 'awaiting_approval' || !paymentReference) return;
    pollStartRef.current = Date.now();
    consecutiveLookupFailRef.current = 0;
    setPollElapsedSec(0);
    setPollTimedOut(false);
    const maxTimeoutSec = isCardMode ? 300 : 180;
    const immediateTimer = window.setTimeout(() => {
      void checkStatusOnce(paymentReference);
    }, 900);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkStatusOnce(paymentReference);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const interval = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - pollStartRef.current) / 1000);
      setPollElapsedSec(elapsed);
      if (elapsed >= maxTimeoutSec) {
        setPollTimedOut(true);
        setFailedStatusKind('timeout');
        const timeoutMsg = `Payment confirmation timed out after ${Math.round(maxTimeoutSec / 60)} minutes. Upload cancelled — tap Re-Check Status if you approved it, or Retry Payment.`;
        setErrorDetail(timeoutMsg);
        setPhase('failed');
        window.clearInterval(interval);
        void checkStatusOnce(paymentReference);
        void createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: effectiveMethod,
          phoneNumber: effectiveContact,
          paymentReference,
          status: 'timeout',
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: timeoutMsg,
          statusMessage: timeoutMsg,
        }).catch(() => {});
        notifyFailedOnce('timeout', timeoutMsg, paymentReference);
        return;
      }
      void checkStatusOnce(paymentReference);
    }, 2000);
    return () => {
      window.clearTimeout(immediateTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [phase, paymentReference, isCardMode, checkStatusOnce, notifyFailedOnce, uploadId, uploadType, title, effectiveMethod, effectiveContact, createOrUpdateUploadPayment]);

  const handleInitiatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorDetail('');

    if (!firebaseUser || !currentProfile) {
      openAuthModal('login');
      return;
    }

    const activeMode = payMethod;
    const ensuredPhone = phoneNumber.trim() ? ensureCountryCode(phoneNumber, selectedCountry) : null;
    const cleanPhone = ensuredPhone?.formatted || '';
    if (!isFreeUpload && activeMode === 'mobile_money' && !cleanPhone) {
      setErrorDetail(`Enter your Mobile Money phone number (country code ${selectedCountry.dialCode} is added automatically).`);
      return;
    }

    setPhase('initiating');
    try {
      await createUploadRecord({
        id: uploadId,
        uploadType,
        title: title || (uploadType === 'song' ? 'Untitled Song' : 'Untitled Video'),
        status: isFreeUpload ? 'processing' : 'awaiting_payment',
        feeZmw: activeFeeZmw,
      }).catch(() => {});

      if (!isFreeUpload && activeMode === 'card') {
        if (!cardHolderName.trim() || !cardEmail.trim().includes('@') || !cardPhone.trim()) {
          setPhase('select');
          setErrorDetail('Enter your full name, valid email, and phone number for Visa/Mastercard checkout.');
          return;
        }
        const cardRes = await initiateLipilaCardPaymentApi({
          purpose: uploadType,
          uploadId,
          title: title || (uploadType === 'song' ? 'Untitled Song' : 'Untitled Video'),
          countryCode: selectedCountry.code,
          countryName: selectedCountry.name,
          currency: selectedCountry.currency,
          customerName: cardHolderName.trim(),
          customerEmail: cardEmail.trim(),
          phoneNumber: cardPhone.trim(),
          city: cardCity.trim() || undefined,
        });
        setPaymentReference(cardRes.paymentReference);
        setCardCheckoutUrl(cardRes.checkoutUrl || '');
        setMerchantInstructions(
          cardRes.checkoutUrl
            ? 'Open the secure Lipila / ZynlePay card checkout below to enter your card number, expiry date (MM/YY), CVV, and OTP. Your upload continues automatically once confirmed.'
            : cardRes.message || 'Complete your card payment to publish your upload.'
        );
        await createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: 'Visa / Mastercard',
          phoneNumber: cardPhone.trim() || cardEmail.trim(),
          paymentReference: cardRes.paymentReference,
          providerTransactionId: cardRes.providerTransactionId,
          status: 'pending',
          workflowStatus: 'PENDING_PAYMENT',
          statusMessage: 'Awaiting Visa / Mastercard confirmation on Lipila.',
        }).catch(() => {});
        setPhase('awaiting_approval');
        return;
      }
      setCardCheckoutUrl('');

      const res = await initiateLipilaUploadPaymentApi({
        uploadId,
        uploadType,
        title: title || (uploadType === 'song' ? 'Untitled Song' : 'Untitled Video'),
        method: network,
        phoneNumber: cleanPhone || (isAdmin ? 'Admin' : 'Free'),
        narration: `Zedvevo ${uploadType === 'song' ? 'Song' : 'Video'}: ${title || 'Upload'} (${isFreeUpload ? 'Free' : `K${activeFeeZmw}`})`,
      });

      setPaymentReference(res.paymentReference);
      setMerchantAccount(res.merchantAccount || '');
      setMerchantInstructions(res.merchantInstructions || '');

      if (res.status === 'insufficient_funds') {
        const reason =
          res.failureReason ||
          res.error ||
          res.message ||
          'Your mobile-money account has insufficient funds to complete this payment.';
        await createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: network,
          phoneNumber: cleanPhone,
          paymentReference: res.paymentReference,
          providerTransactionId: res.providerTransactionId,
          status: 'insufficient_funds',
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: reason,
          statusMessage: reason,
        }).catch(() => {});
        setFailedStatusKind('insufficient_funds');
        setPhase('insufficient_funds');
        setErrorDetail(reason);
        notifyFailedOnce('insufficient_funds', reason, res.paymentReference);
        return;
      }

      if (
        res.status === 'failed' ||
        res.status === 'declined' ||
        res.status === 'cancelled' ||
        res.status === 'timeout'
      ) {
        const reason =
          res.failureReason ||
          res.error ||
          res.message ||
          'The payment was declined or could not be completed.';
        await createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: network,
          phoneNumber: cleanPhone,
          paymentReference: res.paymentReference,
          providerTransactionId: res.providerTransactionId,
          status: res.status,
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: reason,
          statusMessage: reason,
        }).catch(() => {});
        setFailedStatusKind(res.status);
        setPhase('failed');
        setErrorDetail(reason);
        notifyFailedOnce(res.status, reason, res.paymentReference);
        return;
      }

      if (res.status === 'paid' && res.uploadAuthToken) {
        const verifiedIso = new Date().toISOString();
        const txId = res.providerTransactionId || res.paymentReference;
        const paidAmount = isFreeUpload ? 0 : Number(res.amount ?? activeFeeZmw);
        setProviderTxId(txId);
        void createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: network,
          phoneNumber: cleanPhone || (isAdmin ? 'Admin' : 'Free'),
          paymentReference: res.paymentReference,
          providerTransactionId: txId,
          amount: paidAmount,
          status: 'paid',
          workflowStatus: 'PAYMENT_SUCCESSFUL',
          statusMessage: isFreeUpload ? 'Free upload verified.' : `K${paidAmount} payment verified.`,
          uploadAuthProof: res.uploadAuthToken,
          verifiedAt: verifiedIso,
        }).catch(() => {});
        notifyVerifiedOnce({
          uploadAuthToken: res.uploadAuthToken,
          paymentReference: res.paymentReference,
          providerTransactionId: txId,
          uploadId,
          network,
          phoneNumber: cleanPhone || (isAdmin ? 'Admin' : 'Free'),
          amount: paidAmount,
        });
        return;
      }

      await createOrUpdateUploadPayment({
        uploadId,
        uploadType,
        title,
        paymentMethod: network,
        phoneNumber: cleanPhone,
        paymentReference: res.paymentReference,
        providerTransactionId: res.providerTransactionId,
        status: 'pending',
        workflowStatus: 'PENDING_PAYMENT',
        statusMessage: res.merchantInstructions || 'Awaiting Mobile Money PIN confirmation.',
      }).catch(() => {});

      if (res.status === 'paid') {
        await checkStatusOnce(res.paymentReference);
        return;
      }

      setPhase('awaiting_approval');
    } catch (err) {
      const anyErr = err as Error & { code?: string; paymentReference?: string };
      const msg = anyErr?.message || 'Unable to initiate Mobile Money checkout.';
      const derivedFailStatus =
        anyErr?.code === 'INSUFFICIENT_FUNDS' || /insufficient|low balance|not enough funds/i.test(msg)
          ? 'insufficient_funds'
          : 'failed';
      if (derivedFailStatus === 'insufficient_funds') {
        setFailedStatusKind('insufficient_funds');
        setPhase('insufficient_funds');
        setErrorDetail(msg);
      } else if (/fetch|network|timeout/i.test(msg)) {
        setFailedStatusKind('failed');
        setPhase('network_error');
        setErrorDetail(msg);
      } else {
        setFailedStatusKind('failed');
        setPhase('failed');
        setErrorDetail(msg);
      }

      if (anyErr?.paymentReference) {
        setPaymentReference(anyErr.paymentReference);
        await createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: effectiveMethod,
          phoneNumber: effectiveContact || cleanPhone,
          paymentReference: anyErr.paymentReference,
          status: derivedFailStatus,
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: msg,
          statusMessage: msg,
        }).catch(() => {});
      }
      notifyFailedOnce(derivedFailStatus, msg, anyErr?.paymentReference);
    }
  };

  if (phase === 'verified') {
    const pct = uploadProgress ? Math.max(4, Math.min(100, Math.round(uploadProgress.progress))) : 8;
    const isSubmitting = uploadProgress ? Boolean(uploadProgress.submitting) : true;
    const isSuccess = uploadProgress?.statusMsg?.type === 'success';
    const isWarning = !isSubmitting && uploadProgress?.statusMsg?.type === 'warning';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Uploading release"
        className="fixed inset-0 z-[90] zed-obsidian-backdrop bg-[#05050A]/95 text-white flex items-center justify-center p-5 overflow-y-auto"
      >
        <div className="w-full max-w-md rounded-3xl bg-[#11111A]/95 backdrop-blur-2xl border border-[#D946EF]/35 shadow-[0_32px_64px_-16px_rgba(0,0,0,0.85)] p-7 sm:p-8 text-center space-y-6">
          {/* Status Icon Ring */}
          <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
            {isSuccess ? (
              <div className="w-24 h-24 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center shadow-[0_0_32px_rgba(16,185,129,0.45)]">
                <CheckCircle2 className="w-12 h-12 text-emerald-300" />
              </div>
            ) : isWarning ? (
              <div className="w-24 h-24 rounded-full bg-amber-500/20 border-2 border-amber-400 flex items-center justify-center shadow-[0_0_32px_rgba(245,158,11,0.35)]">
                <AlertCircle className="w-12 h-12 text-amber-300" />
              </div>
            ) : (
              <>
                <div className="absolute inset-0 rounded-full border-4 border-[#C8F900]/20" />
                <div className="absolute inset-0 rounded-full border-4 border-transparent border-t-[#C8F900] border-r-[#D946EF] animate-spin" />
                <div className="w-16 h-16 rounded-full bg-[#D946EF]/20 border border-[#D946EF]/45 flex items-center justify-center">
                  <UploadCloud className="w-8 h-8 text-[#C8F900]" />
                </div>
              </>
            )}
          </div>

          {/* Heading & Release Info */}
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{isFreeUpload ? 'Free Upload Verified' : `K${activeFeeZmw} Payment Verified`}</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              {isSuccess
                ? 'Upload Complete!'
                : isWarning
                  ? 'Upload Paused'
                  : `Uploading Your ${uploadType === 'song' ? 'Song' : 'Video'}...`}
            </h2>
            <p className="text-sm font-semibold text-zinc-200 truncate">{title}</p>
            {(providerTxId || paymentReference) && (
              <p className="text-[11px] font-mono text-zinc-400 break-all">
                Ref: {providerTxId || paymentReference}
              </p>
            )}
          </div>

          {/* Live Progress Bar & Step */}
          <div className="rounded-2xl bg-[#151520] border border-white/10 p-4 space-y-3 text-left">
            <div className="flex items-center justify-between gap-2 text-xs font-bold">
              <span className="text-zinc-200 truncate flex items-center gap-2">
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 text-[#C8F900] animate-spin shrink-0" />}
                <span className="truncate">
                  {isSuccess
                    ? 'Refreshing to open your copyable share link...'
                    : uploadProgress?.stepLabel || 'Starting upload & processing media...'}
                </span>
              </span>
              <span className="text-[#C8F900] font-extrabold tabular-nums shrink-0">{pct}%</span>
            </div>
            {/* Auto-publish pipeline steps */}
            {uploadType === 'song' && (
              <div className="grid grid-cols-4 gap-1.5 pb-1">
                {[
                  { label: 'Paid', active: true, done: true },
                  { label: 'Queued', active: pct >= 5, done: pct >= 12 || isSuccess },
                  { label: 'Uploading', active: pct >= 12 && !isWarning, done: isSuccess },
                  { label: 'Published', active: isSuccess, done: isSuccess },
                ].map((step) => (
                  <div
                    key={step.label}
                    className={`rounded-lg px-2 py-1 text-center text-[10px] font-extrabold border ${
                      step.done
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : step.active
                          ? 'bg-[#D946EF]/20 border-[#D946EF]/45 text-[#C8F900]'
                          : 'bg-white/5 border-white/10 text-zinc-500'
                    }`}
                  >
                    {step.label}
                  </div>
                ))}
              </div>
            )}
            <div className="w-full h-3 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isSuccess
                    ? 'bg-emerald-400'
                    : isWarning
                      ? 'bg-amber-400'
                      : 'bg-gradient-to-r from-[#D946EF] via-[#C8F900] to-[#D4FF26]'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
            {uploadProgress?.statusMsg ? (
              <p
                className={`text-xs font-semibold leading-relaxed ${
                  isSuccess ? 'text-emerald-200' : 'text-amber-200'
                }`}
              >
                {uploadProgress.statusMsg.text}
              </p>
            ) : (
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Please keep this page open until your upload finishes. Once complete, the app will automatically refresh so you can copy and share your link.
              </p>
            )}
          </div>

          {/* Actions: NEVER allow closing while actively uploading a paid release */}
          {!isSubmitting && (
            <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-1">
              {isWarning && uploadProgress?.statusMsg?.canRetry && uploadProgress?.onRetryUpload && (
                <button
                  type="button"
                  onClick={uploadProgress.onRetryUpload}
                  className="w-full sm:flex-1 zed-btn-gold font-extrabold py-3 px-4 rounded-full text-xs shadow-lg"
                >
                  Retry Upload (No Extra Charge)
                </button>
              )}
              {uploadProgress?.onClose && (
                <button
                  type="button"
                  onClick={uploadProgress.onClose}
                  className={`w-full sm:flex-1 font-bold py-3 px-4 rounded-full text-xs ${
                    isSuccess
                      ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                      : 'bg-white/10 hover:bg-white/20 border border-white/20 text-white'
                  }`}
                >
                  {isSuccess ? 'Done' : 'Close'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="ios-sheet max-w-md w-full p-6 md:p-7 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="text-center border-b border-white/10 pb-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8F900]">
            {uploadType === 'song' ? 'Song Upload Only Fee (Lipila)' : 'Video Upload Only Fee (Lipila)'}
          </p>
          <h3 className="font-display text-lg font-extrabold text-white mt-1 line-clamp-1">
            {uploadType === 'song' ? 'Publish Song Release' : 'Publish Video Release'}
          </h3>
          <p className="text-xs text-zinc-400 truncate mt-0.5">{title}</p>
          <p className="text-3xl font-extrabold text-white mt-2 tabular-nums">
            {isAdmin ? (
              <>
                FREE <span className="text-xs text-emerald-400 font-bold">ADMIN ACCESS</span>
              </>
            ) : activeFeeZmw <= 0 ? (
              <>
                FREE <span className="text-xs text-emerald-400 font-bold">PROMO / ZERO FEE</span>
              </>
            ) : (
              <>
                K{activeFeeZmw} <span className="text-xs text-zinc-400 font-bold">ZMW</span>
              </>
            )}
          </p>
          {!isFreeUpload && !isZm && (
            <p className="text-[11px] font-semibold text-[#C8F900] mt-0.5 tabular-nums">
              {formatZmwWithLocal(activeFeeZmw, selectedCountry)}
            </p>
          )}
        </div>

        {integrationsStatus && !integrationsStatus.lipila.configured && !isFreeUpload && (
          <div className="bg-amber-500/15 border border-amber-400/35 rounded-2xl p-3.5 flex items-start gap-2.5 text-xs text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
            <span>
              Gateway payment credentials are not configured on the server yet. Real Mobile Money verification requires server-side API keys.
            </span>
          </div>
        )}

        {/* Phase: Select Network & Phone */}
        {(phase === 'select' || phase === 'initiating') && (
          <form onSubmit={handleInitiatePayment} className="space-y-4">
            {isFreeUpload ? (
              <div className="bg-emerald-500/15 border border-emerald-400/35 rounded-2xl p-4 text-xs text-emerald-200 space-y-1">
                <p className="font-extrabold flex items-center gap-1.5 text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />{' '}
                  {isAdmin ? 'Admin Free Access Enabled' : 'Free Upload Active'}
                </p>
                <p className="text-[11px] leading-relaxed">
                  {isAdmin
                    ? 'Verified administrator accounts publish songs and videos immediately with zero upload fee.'
                    : `Uploads for ${uploadType === 'song' ? 'songs' : 'videos'} are currently set to Free (K0 ZMW) by Zedvevo Admin.`}
                </p>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-bold text-zinc-200 mb-1">
                    Country &amp; Currency
                  </label>
                  <div className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2">
                    <Globe className="w-4 h-4 text-[#C8F900] shrink-0" />
                    <select
                      value={selectedCountry.code}
                      onChange={(e) => {
                        const info = findCountryInfo(e.target.value);
                        setCountryCode(info.code);
                      }}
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
                    <div>
                      <label className="block text-xs font-bold text-zinc-200 mb-2">
                        Select Mobile Money Network
                      </label>
                      <div className="space-y-2">
                        {MOBILE_NETWORKS.map((net) => (
                          <button
                            key={net.name}
                            type="button"
                            onClick={() => setNetwork(net.name)}
                            className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between transition-all ${
                              network === net.name
                                ? 'border-[#C8F900] bg-[#C8F900]/15 text-white'
                                : 'border-white/10 bg-[#151520] text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <Smartphone className="w-4 h-4 text-[#C8F900]" />
                              <span className="text-xs font-extrabold">{net.name}</span>
                            </div>
                            <span className="text-[11px] font-semibold text-zinc-400">{net.hint}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <MobileMoneyPhoneInput
                      label="Mobile Money Number"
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
                      value={cardHolderName}
                      onChange={(e) => setCardHolderName(e.target.value)}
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
              </>
            )}

            {errorDetail && (
              <p className="text-xs font-semibold text-amber-200 bg-amber-500/15 border border-amber-400/35 rounded-xl px-3 py-2">
                {errorDetail}
              </p>
            )}

            <button
              type="submit"
              disabled={phase === 'initiating'}
              className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3 rounded-full text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              {isFreeUpload ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {phase === 'initiating'
                ? isFreeUpload
                  ? 'Activating Free Upload...'
                  : payMethod === 'mobile_money'
                    ? 'Requesting Mobile Money Prompt...'
                    : 'Opening Secure Card Checkout...'
                : isAdmin
                  ? 'Continue Free & Upload Now (Admin)'
                  : activeFeeZmw <= 0
                    ? 'Continue Free & Upload Now'
                    : payMethod === 'mobile_money'
                      ? `Pay K${activeFeeZmw} via Mobile Money`
                      : `Pay K${activeFeeZmw} via Visa / Mastercard`}
            </button>

            <button
              type="button"
              onClick={onCancel}
              className="w-full text-center text-xs text-zinc-400 hover:text-white font-semibold"
            >
              Cancel Upload
            </button>
          </form>
        )}

        {/* Phase: Awaiting Mobile Money Approval */}
        {phase === 'awaiting_approval' && (
          <div className="space-y-4">
            <div className="bg-[#151520] border border-[#D946EF]/35 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-extrabold text-white">
                <Clock className="w-4 h-4 text-[#C8F900]" />
                {cardCheckoutUrl
                  ? `Complete K${activeFeeZmw} Card Checkout`
                  : `Approve K${activeFeeZmw} Payment on Your Phone`}
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                <span className="text-zinc-400">Amount:</span>
                <span className="font-bold text-[#C8F900] tabular-nums">K{activeFeeZmw} ZMW</span>
                <span className="text-zinc-400">Method:</span>
                <span className="font-bold text-white">{cardCheckoutUrl ? 'Visa / Mastercard' : network}</span>
                {!cardCheckoutUrl && (
                  <>
                    <span className="text-zinc-400">Phone Number:</span>
                    <span className="font-bold text-white">{phoneNumber}</span>
                  </>
                )}
                <span className="text-zinc-400">Reference:</span>
                <span className="font-mono font-bold text-white break-all">{paymentReference}</span>
                {merchantAccount && (
                  <>
                    <span className="text-zinc-400">Merchant:</span>
                    <span className="font-bold text-white">{merchantAccount}</span>
                  </>
                )}
              </div>
              {cardCheckoutUrl && (
                <a
                  href={cardCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full zed-btn-gold font-extrabold py-3 px-3 rounded-full text-xs transition-colors"
                >
                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  <span>Enter Card Number, Expiry &amp; CVV</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}
              {merchantInstructions && (
                <p className="text-[11px] text-zinc-200 bg-[#0B0B12] rounded-xl p-2.5 border border-white/10">
                  {merchantInstructions}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#C8F900]">
                <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                {pollTimedOut ? 'Confirmation taking longer than expected' : 'Verifying payment confirmation with Lipila...'}
              </span>
              <span className="font-mono text-[11px] tabular-nums">{pollElapsedSec}s</span>
            </div>

            {pollTimedOut && (
              <div className="bg-rose-500/15 border border-rose-400/35 rounded-xl p-3 text-[11px] text-rose-200 space-y-1">
                <p className="font-bold">Payment confirmation timed out</p>
                <p>If you approved the prompt, tap Check Status below. If it was cancelled or timed out, tap Retry Payment.</p>
              </div>
            )}

            <button
              type="button"
              disabled={checkingStatus}
              onClick={() => void checkStatusOnce(paymentReference)}
              className="w-full zed-btn-icon disabled:opacity-60 font-extrabold py-3 rounded-full text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
              {checkingStatus ? 'Checking with Lipila...' : 'Check Status'}
            </button>

            <button
              type="button"
              onClick={() => {
                setPhase('select');
                setErrorDetail('');
                setPollTimedOut(false);
              }}
              className="w-full text-center text-xs text-zinc-400 hover:text-white font-semibold"
            >
              {pollTimedOut ? 'Retry Payment with Same or Another Number' : 'Try Another Number or Cancel'}
            </button>
          </div>
        )}

        {/* Phase: Insufficient Funds (Clear Red FAILED Badge + Exact Reason + Retry Payment) */}
        {phase === 'insufficient_funds' && (
          <div className="space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-rose-400 flex items-center justify-center mx-auto">
              <XCircle className="w-7 h-7" />
            </div>
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-600 text-white text-[11px] font-extrabold uppercase tracking-wider">
                <XCircle className="w-3.5 h-3.5" /> FAILED
              </span>
            </div>
            <div className="space-y-2">
              <h4 className="font-display text-lg font-extrabold text-rose-400 tracking-wide">
                PAYMENT FAILED
              </h4>
              <p className="text-xs font-semibold text-zinc-200">
                {errorDetail || 'Your mobile-money account has insufficient funds to complete this payment.'}
              </p>
              <p className="text-xs font-extrabold text-white">
                Upload fee: {isFreeUpload ? 'Free (K0 ZMW)' : `K${activeFeeZmw} ZMW`}
              </p>
              {paymentReference && (
                <p className="text-[11px] font-mono text-zinc-400">Ref: {paymentReference}</p>
              )}
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-[11px] font-bold text-rose-200">
                Upload blocked — your {uploadType === 'song' ? 'song' : 'video'} was NOT uploaded or published.
              </div>
              <p className="text-xs text-zinc-400">
                Please top up your mobile-money account and tap Retry Payment. Your details are preserved.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setPhase('select');
                  setErrorDetail('');
                }}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold py-3 rounded-full text-xs"
              >
                Retry Payment
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="bg-[#151520] hover:bg-white/10 border border-white/15 text-white font-bold py-3 rounded-full text-xs"
              >
                Cancel Upload
              </button>
            </div>
          </div>
        )}

        {/* Phase: Failed / Declined / Cancelled / Timeout */}
        {(phase === 'failed' || phase === 'network_error') && (
          <div className="space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-rose-400 flex items-center justify-center mx-auto">
              {phase === 'network_error' ? <WifiOff className="w-6 h-6" /> : <XCircle className="w-7 h-7" />}
            </div>
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-600 text-white text-[11px] font-extrabold uppercase tracking-wider">
                <XCircle className="w-3.5 h-3.5" /> FAILED
              </span>
            </div>
            <div className="space-y-1.5">
              <h4 className="font-display text-base font-extrabold text-rose-400 tracking-wide">
                {phase === 'network_error'
                  ? 'NETWORK CONNECTION ISSUE'
                  : failedStatusKind === 'cancelled'
                    ? 'PAYMENT CANCELLED'
                    : failedStatusKind === 'timeout'
                      ? 'PAYMENT EXPIRED'
                      : 'PAYMENT FAILED'}
              </h4>
              <p className="text-xs font-semibold text-zinc-200 leading-relaxed">
                {errorDetail || 'Payment could not be verified. Your upload was not published.'}
              </p>
              {paymentReference && (
                <p className="text-[11px] font-mono text-zinc-400">Ref: {paymentReference}</p>
              )}
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-[11px] font-bold text-rose-200">
                Upload blocked — your {uploadType === 'song' ? 'song' : 'video'} was NOT uploaded or published.
              </div>
              <p className="text-[11px] text-zinc-400">
                Your details remain saved — tap Retry Payment to try again.
              </p>
            </div>
            <div className="space-y-2 pt-1">
              {paymentReference && (
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={() => void checkStatusOnce(paymentReference)}
                  className="w-full zed-btn-gold disabled:opacity-60 font-extrabold py-2.5 rounded-full text-xs"
                >
                  {checkingStatus ? 'Checking with Lipila...' : 'Re-Check Payment Status'}
                </button>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPhase('select');
                    setErrorDetail('');
                  }}
                  className="bg-rose-600 hover:bg-rose-700 text-white font-bold py-2.5 rounded-full text-xs"
                >
                  Retry Payment
                </button>
                <button
                  type="button"
                  onClick={onCancel}
                  className="bg-[#151520] hover:bg-white/10 border border-white/15 text-white font-bold py-2.5 rounded-full text-xs"
                >
                  Cancel Upload
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
