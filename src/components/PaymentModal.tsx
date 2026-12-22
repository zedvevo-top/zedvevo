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
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { MobileMoneyNetwork } from '../types';
import {
  initiateLipilaUploadPaymentApi,
  pollLipilaPaymentStatusApi,
} from '../services/uploadService';

export interface VerifiedUploadPaymentProof {
  uploadAuthToken: string;
  paymentReference: string;
  providerTransactionId: string;
  uploadId: string;
  network: MobileMoneyNetwork;
  phoneNumber: string;
  amount: number;
}

export type FailedUploadPaymentStatus =
  | 'insufficient_funds'
  | 'declined'
  | 'cancelled'
  | 'timeout'
  | 'failed';

export interface FailedUploadPaymentInfo {
  uploadId: string;
  uploadType: 'song' | 'video';
  paymentReference?: string;
  status: FailedUploadPaymentStatus;
  reason: string;
}

export interface PaymentCardUploadProgress {
  submitting: boolean;
  progress: number;
  stepLabel: string;
  statusMsg?: { type: 'success' | 'warning'; text: string; canRetry?: boolean } | null;
  onCancelUpload?: () => void;
  onRetryUpload?: () => void;
  onClose?: () => void;
}

interface PaymentModalProps {
  uploadType: 'song' | 'video';
  uploadId: string;
  title: string;
  preVerifiedProof?: VerifiedUploadPaymentProof | null;
  uploadProgress?: PaymentCardUploadProgress;
  onVerified: (proof: VerifiedUploadPaymentProof) => void;
  onFailed?: (info: FailedUploadPaymentInfo) => void;
  onCancel: () => void;
}

const TERMINAL_FAIL_STATUSES = new Set<string>([
  'insufficient_funds',
  'declined',
  'cancelled',
  'timeout',
  'failed',
]);

function getDefaultFailureReason(status: FailedUploadPaymentStatus): string {
  switch (status) {
    case 'insufficient_funds':
      return 'Your mobile-money account has insufficient funds to complete the K12 upload fee.';
    case 'cancelled':
      return 'Payment was cancelled before completion.';
    case 'timeout':
      return 'Payment prompt timed out before PIN approval.';
    case 'declined':
      return 'Payment was declined by your mobile-money provider or wrong PIN was entered.';
    default:
      return 'Payment could not be completed.';
  }
}

const MOBILE_NETWORKS: Array<{ name: MobileMoneyNetwork; hint: string }> = [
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
    openAuthModal,
    integrationsStatus,
    createUploadRecord,
    createOrUpdateUploadPayment,
  } = useZedvevo();

  const [network, setNetwork] = useState<MobileMoneyNetwork>('MTN Mobile Money');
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

  const [paymentReference, setPaymentReference] = useState(preVerifiedProof?.paymentReference || '');
  const [merchantAccount, setMerchantAccount] = useState('');
  const [merchantInstructions, setMerchantInstructions] = useState('');
  const [providerTxId, setProviderTxId] = useState(preVerifiedProof?.providerTransactionId || '');
  const [errorDetail, setErrorDetail] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const verifiedNotifiedRef = useRef(false);
  const failedNotifiedRef = useRef<string | null>(null);

  useEffect(() => {
    verifiedNotifiedRef.current = false;
    failedNotifiedRef.current = null;
  }, [uploadId]);

  const notifyVerifiedOnce = useCallback(
    (proof: VerifiedUploadPaymentProof) => {
      if (verifiedNotifiedRef.current) return;
      verifiedNotifiedRef.current = true;
      failedNotifiedRef.current = null;
      setPhase('verified');
      onVerified(proof);
    },
    [onVerified]
  );

  const handlePaymentFailure = useCallback(
    (
      status: FailedUploadPaymentStatus,
      rawReason: string | undefined,
      refToRecord?: string,
      txId?: string
    ) => {
      if (verifiedNotifiedRef.current) return;
      const reason = (rawReason && rawReason.trim()) || getDefaultFailureReason(status);
      const cancelNote = `Upload cancelled: ${reason}`;
      const cleanRef = refToRecord || undefined;

      setErrorDetail(reason);
      setPhase(status === 'insufficient_funds' ? 'insufficient_funds' : 'failed');

      const notifyKey = `${uploadId}:${cleanRef || 'no-ref'}:${status}`;
      if (failedNotifiedRef.current === notifyKey) return;
      failedNotifiedRef.current = notifyKey;

      void createUploadRecord({
        id: uploadId,
        uploadType,
        title: title || (uploadType === 'song' ? 'Untitled Song' : 'Untitled Video'),
        status: 'failed',
        paymentReference: cleanRef,
        errorMessage: cancelNote,
      }).catch(() => {});

      if (cleanRef) {
        void createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: network,
          phoneNumber: phoneNumber.trim(),
          paymentReference: cleanRef,
          providerTransactionId: txId,
          status,
          statusMessage: cancelNote,
        }).catch(() => {});
      }

      onFailed?.({
        uploadId,
        uploadType,
        paymentReference: cleanRef,
        status,
        reason,
      });
    },
    [uploadId, uploadType, title, network, phoneNumber, createUploadRecord, createOrUpdateUploadPayment, onFailed]
  );

  const checkStatusOnce = useCallback(
    async (refToCheck: string) => {
      if (!refToCheck || verifiedNotifiedRef.current) return;
      setCheckingStatus(true);
      try {
        const statusRes = await pollLipilaPaymentStatusApi(refToCheck, {
          uploadId,
          uploadType,
          method: network,
          phoneNumber: phoneNumber.trim(),
        });
        if (statusRes.status === 'paid' && statusRes.uploadAuthToken) {
          const verifiedIso = statusRes.verifiedAt || new Date().toISOString();
          const txId = statusRes.providerTransactionId || refToCheck;
          setProviderTxId(txId);
          void createOrUpdateUploadPayment({
            uploadId,
            uploadType,
            title,
            paymentMethod: network,
            phoneNumber: phoneNumber.trim(),
            paymentReference: refToCheck,
            providerTransactionId: txId,
            status: 'paid',
            statusMessage: 'Verified via Lipila gateway.',
            uploadAuthProof: statusRes.uploadAuthToken,
            verifiedAt: verifiedIso,
          }).catch(() => {});

          notifyVerifiedOnce({
            uploadAuthToken: statusRes.uploadAuthToken,
            paymentReference: refToCheck,
            providerTransactionId: txId,
            uploadId,
            network,
            phoneNumber: phoneNumber.trim(),
            amount: 12,
          });
          return;
        }

        if (TERMINAL_FAIL_STATUSES.has(statusRes.status)) {
          handlePaymentFailure(
            statusRes.status as FailedUploadPaymentStatus,
            statusRes.failureReason || statusRes.error || statusRes.message,
            refToCheck,
            statusRes.providerTransactionId
          );
          return;
        }

        if (statusRes.expiredPrompt) {
          handlePaymentFailure(
            'timeout',
            statusRes.message || 'Payment prompt timed out before PIN approval. Please try again.',
            refToCheck,
            statusRes.providerTransactionId
          );
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach payment verification server.';
        if (/network|fetch|timeout/i.test(msg)) {
          setPhase('network_error');
        }
        setErrorDetail(msg);
      } finally {
        setCheckingStatus(false);
      }
    },
    [uploadId, uploadType, title, network, phoneNumber, createOrUpdateUploadPayment, notifyVerifiedOnce, handlePaymentFailure]
  );

  // Automatic fast polling + real-time SSE sync while awaiting Mobile Money PIN approval
  useEffect(() => {
    if (phase !== 'awaiting_approval' || !paymentReference) return;
    const immediateTimer = window.setTimeout(() => {
      void checkStatusOnce(paymentReference);
    }, 500);
    const interval = window.setInterval(() => {
      void checkStatusOnce(paymentReference);
    }, 1200);
    const handleFocusOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void checkStatusOnce(paymentReference);
      }
    };
    const handlePaymentSync = (evt: Event) => {
      const detail = (evt as CustomEvent<Record<string, unknown>>).detail;
      if (!detail || detail.paymentReference !== paymentReference) return;
      const syncStatus = String(detail.status || '');
      if (syncStatus === 'paid') {
        void checkStatusOnce(paymentReference);
      } else if (TERMINAL_FAIL_STATUSES.has(syncStatus)) {
        const reason =
          (typeof detail.failureReason === 'string' && detail.failureReason) ||
          (typeof detail.statusMessage === 'string' && detail.statusMessage) ||
          undefined;
        const txId =
          typeof detail.providerTransactionId === 'string' ? detail.providerTransactionId : undefined;
        handlePaymentFailure(syncStatus as FailedUploadPaymentStatus, reason, paymentReference, txId);
      }
    };
    window.addEventListener('online', handleFocusOrOnline);
    window.addEventListener('focus', handleFocusOrOnline);
    document.addEventListener('visibilitychange', handleFocusOrOnline);
    window.addEventListener('zedvevo:payment-sync', handlePaymentSync);
    return () => {
      window.clearTimeout(immediateTimer);
      window.clearInterval(interval);
      window.removeEventListener('online', handleFocusOrOnline);
      window.removeEventListener('focus', handleFocusOrOnline);
      document.removeEventListener('visibilitychange', handleFocusOrOnline);
      window.removeEventListener('zedvevo:payment-sync', handlePaymentSync);
    };
  }, [phase, paymentReference, checkStatusOnce, handlePaymentFailure]);

  const handleInitiatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorDetail('');

    if (!firebaseUser || !currentProfile) {
      openAuthModal('login');
      return;
    }

    const cleanPhone = phoneNumber.trim();
    if (!isAdmin && !cleanPhone) {
      setErrorDetail('Enter your Mobile Money phone number (e.g. 097xxxxxxx).');
      return;
    }

    setPhase('initiating');
    try {
      await createUploadRecord({
        id: uploadId,
        uploadType,
        title: title || (uploadType === 'song' ? 'Untitled Song' : 'Untitled Video'),
        status: 'awaiting_payment',
      }).catch(() => {});

      const res = await initiateLipilaUploadPaymentApi({
        uploadId,
        uploadType,
        title: title || (uploadType === 'song' ? 'Untitled Song' : 'Untitled Video'),
        method: network,
        phoneNumber: cleanPhone || 'Admin',
        narration: `Zedvevo ${uploadType === 'song' ? 'Song' : 'Video'}: ${title || 'Upload'} (K12)`,
      });

      setPaymentReference(res.paymentReference);
      setMerchantAccount(res.merchantAccount || '');
      setMerchantInstructions(res.merchantInstructions || '');

      if (TERMINAL_FAIL_STATUSES.has(res.status)) {
        handlePaymentFailure(
          res.status as FailedUploadPaymentStatus,
          res.failureReason || res.error || res.message,
          res.paymentReference,
          res.providerTransactionId
        );
        return;
      }

      if (res.status === 'paid' && res.uploadAuthToken) {
        const verifiedIso = new Date().toISOString();
        const txId = res.providerTransactionId || res.paymentReference;
        setProviderTxId(txId);
        void createOrUpdateUploadPayment({
          uploadId,
          uploadType,
          title,
          paymentMethod: network,
          phoneNumber: cleanPhone,
          paymentReference: res.paymentReference,
          providerTransactionId: txId,
          status: 'paid',
          statusMessage: 'K12 payment verified.',
          uploadAuthProof: res.uploadAuthToken,
          verifiedAt: verifiedIso,
        }).catch(() => {});
        notifyVerifiedOnce({
          uploadAuthToken: res.uploadAuthToken,
          paymentReference: res.paymentReference,
          providerTransactionId: txId,
          uploadId,
          network,
          phoneNumber: cleanPhone || 'Admin',
          amount: isAdmin ? 0 : 12,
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
      if (anyErr?.paymentReference) {
        setPaymentReference(anyErr.paymentReference);
      }
      if (anyErr?.code === 'INSUFFICIENT_FUNDS' || /insufficient|low balance|not enough funds/i.test(msg)) {
        handlePaymentFailure('insufficient_funds', msg, anyErr?.paymentReference);
      } else if (/fetch|network|timeout/i.test(msg)) {
        setPhase('network_error');
        setErrorDetail(msg);
      } else {
        handlePaymentFailure('failed', msg, anyErr?.paymentReference);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#071B3A]/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="ios-sheet max-w-md w-full p-6 md:p-7 space-y-5 shadow-2xl border border-[#DCE6F2] max-h-[90vh] overflow-y-auto">
        <div className="text-center border-b border-[#E8EEF6] pb-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#236BCE]">
            Mobile Money Upload Fee (Lipila)
          </p>
          <h3 className="font-display text-lg font-extrabold text-[#071B3A] mt-1 line-clamp-1">
            {uploadType === 'song' ? 'Publish Song Release' : 'Publish Video Release'}
          </h3>
          <p className="text-xs text-[#5A6B82] truncate mt-0.5">{title}</p>
          <p className="text-3xl font-extrabold text-[#071B3A] mt-2 tabular-nums">
            {isAdmin ? (
              <>
                FREE <span className="text-xs text-emerald-600 font-bold">ADMIN ACCESS</span>
              </>
            ) : (
              <>
                K12 <span className="text-xs text-[#5A6B82] font-bold">ZMW</span>
              </>
            )}
          </p>
        </div>

        {integrationsStatus && !integrationsStatus.lipila.configured && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              Gateway payment credentials are not configured on the server yet. Real Mobile Money verification requires server-side API keys.
            </span>
          </div>
        )}

        {/* Phase: Select Network & Phone */}
        {(phase === 'select' || phase === 'initiating') && (
          <form onSubmit={handleInitiatePayment} className="space-y-4">
            {isAdmin ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-xs text-emerald-900 space-y-1">
                <p className="font-extrabold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" /> Admin Free Access Enabled
                </p>
                <p className="text-[11px] leading-relaxed">
                  Verified administrator accounts publish songs and videos immediately with zero upload fee.
                </p>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-bold text-[#071B3A] mb-2">
                    Select Zambian Mobile Money Network
                  </label>
                  <div className="space-y-2">
                    {MOBILE_NETWORKS.map((net) => (
                      <button
                        key={net.name}
                        type="button"
                        onClick={() => setNetwork(net.name)}
                        className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between transition-all ${
                          network === net.name
                            ? 'border-[#236BCE] bg-[#EDF3FC] text-[#071B3A]'
                            : 'border-[#DCE6F2] bg-white text-[#142238] hover:bg-[#F5F7FA]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <Smartphone className="w-4 h-4 text-[#236BCE]" />
                          <span className="text-xs font-extrabold">{net.name}</span>
                        </div>
                        <span className="text-[11px] font-semibold text-[#5A6B82]">{net.hint}</span>
                      </button>
                    ))}
                  </div>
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
                    placeholder="e.g. 0977123456 or +260977123456"
                    className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-4 py-2.5 text-sm font-semibold text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                  />
                </div>
              </>
            )}

            {errorDetail && (
              <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {errorDetail}
              </p>
            )}

            <button
              type="submit"
              disabled={phase === 'initiating'}
              className="w-full bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold py-3 rounded-2xl text-xs flex items-center justify-center gap-1.5"
            >
              {isAdmin ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {phase === 'initiating'
                ? isAdmin
                  ? 'Activating Free Admin Upload...'
                  : 'Requesting Mobile Money Prompt...'
                : isAdmin
                  ? 'Continue Free & Upload Now (Admin)'
                  : 'Pay K12 via Mobile Money'}
            </button>

            <button
              type="button"
              onClick={onCancel}
              className="w-full text-center text-xs text-[#5A6B82] hover:text-[#071B3A] font-semibold"
            >
              Cancel Upload
            </button>
          </form>
        )}

        {/* Phase: Awaiting Mobile Money Approval */}
        {phase === 'awaiting_approval' && (
          <div className="space-y-4">
            <div className="bg-[#EDF3FC] border border-[#236BCE]/30 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-extrabold text-[#071B3A]">
                <Clock className="w-4 h-4 text-[#236BCE]" />
                Approve K12 Payment on Your Phone
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                <span className="text-[#5A6B82]">Amount:</span>
                <span className="font-bold text-[#071B3A] tabular-nums">K12 ZMW</span>
                <span className="text-[#5A6B82]">Network:</span>
                <span className="font-bold text-[#071B3A]">{network}</span>
                <span className="text-[#5A6B82]">Phone Number:</span>
                <span className="font-bold text-[#071B3A]">{phoneNumber}</span>
                <span className="text-[#5A6B82]">Reference:</span>
                <span className="font-mono font-bold text-[#071B3A] break-all">{paymentReference}</span>
                {merchantAccount && (
                  <>
                    <span className="text-[#5A6B82]">Merchant:</span>
                    <span className="font-bold text-[#071B3A]">{merchantAccount}</span>
                  </>
                )}
              </div>
              {merchantInstructions && (
                <p className="text-[11px] text-[#142238] bg-white rounded-xl p-2.5 border border-[#DCE6F2]">
                  {merchantInstructions}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-[#5A6B82] justify-center">
              <RefreshCw className={`w-3.5 h-3.5 text-[#236BCE] ${checkingStatus ? 'animate-spin' : ''}`} />
              <span>Verifying payment confirmation with Lipila...</span>
            </div>

            <button
              type="button"
              disabled={checkingStatus}
              onClick={() => void checkStatusOnce(paymentReference)}
              className="w-full bg-[#236BCE] hover:bg-[#1D5BB3] disabled:opacity-60 text-white font-bold py-3 rounded-2xl text-xs flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>

            <button
              type="button"
              onClick={() => {
                setPhase('select');
                setErrorDetail('');
              }}
              className="w-full text-center text-xs text-[#5A6B82] hover:text-[#071B3A] font-semibold"
            >
              Try Another Number or Cancel
            </button>
          </div>
        )}

        {/* Phase: Insufficient Funds (Upload Cancelled With Note) */}
        {phase === 'insufficient_funds' && (
          <div className="space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
              <XCircle className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h4 className="font-display text-lg font-extrabold text-[#071B3A] tracking-wide">
                PAYMENT FAILED — UPLOAD CANCELLED
              </h4>
              <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {uploadType === 'song' ? 'Song' : 'Video'} upload was automatically cancelled. Nothing was published.
              </p>
              <p className="text-xs font-semibold text-[#142238]">
                Your mobile-money account has insufficient funds to complete this payment.
              </p>
              <p className="text-xs font-extrabold text-[#071B3A]">Upload fee: K12</p>
              <p className="text-xs text-[#5A6B82]">
                Please top up your mobile-money account and try again.
              </p>
              {paymentReference && (
                <p className="text-[11px] font-mono text-[#5A6B82]">Ref: {paymentReference}</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  failedNotifiedRef.current = null;
                  setPhase('select');
                  setErrorDetail('');
                }}
                className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-3 rounded-2xl text-xs"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="bg-[#F5F7FA] hover:bg-[#EAF0F8] border border-[#DCE6F2] text-[#071B3A] font-bold py-3 rounded-2xl text-xs"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Phase: Generic Failed / Declined / Cancelled / Timed Out */}
        {(phase === 'failed' || phase === 'network_error') && (
          <div className="space-y-4 text-center">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${phase === 'network_error' ? 'bg-amber-50 border-amber-200 text-amber-600' : 'bg-red-50 border-red-200 text-red-600'}`}>
              {phase === 'network_error' ? <WifiOff className="w-6 h-6" /> : <XCircle className="w-7 h-7" />}
            </div>
            <div className="space-y-1.5">
              <h4 className="font-display text-base font-extrabold text-[#071B3A]">
                {phase === 'network_error' ? 'NETWORK CONNECTION ISSUE' : 'PAYMENT FAILED — UPLOAD CANCELLED'}
              </h4>
              {phase !== 'network_error' && (
                <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {uploadType === 'song' ? 'Song' : 'Video'} upload was automatically cancelled. Nothing was published.
                </p>
              )}
              <p className="text-xs text-[#5A6B82]">
                {errorDetail || 'Payment could not be verified. Your upload was cancelled.'}
              </p>
              {paymentReference && (
                <p className="text-[11px] font-mono text-[#5A6B82]">Ref: {paymentReference}</p>
              )}
            </div>
            <div className="space-y-2 pt-1">
              {paymentReference && (
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={() => void checkStatusOnce(paymentReference)}
                  className="w-full bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-bold py-2.5 rounded-2xl text-xs"
                >
                  {checkingStatus ? 'Checking...' : 'Refresh Status'}
                </button>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    failedNotifiedRef.current = null;
                    setPhase('select');
                    setErrorDetail('');
                  }}
                  className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-2.5 rounded-2xl text-xs"
                >
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={onCancel}
                  className="bg-[#F5F7FA] hover:bg-[#EAF0F8] border border-[#DCE6F2] text-[#071B3A] font-bold py-2.5 rounded-2xl text-xs"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Phase: Verified -> Transforms into live Song / Video Upload Progress */}
        {phase === 'verified' && (
          <div className="space-y-4 py-2">
            <div className="text-center space-y-1.5">
              <CheckCircle2 className="w-11 h-11 text-emerald-600 mx-auto" />
              <h4 className="font-display font-extrabold text-base text-[#071B3A]">
                {uploadProgress?.statusMsg?.type === 'success'
                  ? `${uploadType === 'song' ? 'Song' : 'Video'} Published!`
                  : 'K12 Payment Verified'}
              </h4>
              <p className="text-[11px] text-[#5A6B82]">
                Transaction ID:{' '}
                <span className="font-mono font-bold text-[#071B3A]">
                  {providerTxId || paymentReference}
                </span>
              </p>
            </div>

            {uploadProgress ? (
              <div className="space-y-3">
                <div className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#071B3A]">
                    <span>
                      {uploadProgress.statusMsg?.type === 'success'
                        ? 'Upload Complete'
                        : uploadProgress.statusMsg?.type === 'warning'
                          ? 'Upload Paused'
                          : `Uploading ${uploadType === 'song' ? 'Song' : 'Video'}...`}
                    </span>
                    <span className="tabular-nums text-[#236BCE]">
                      {Math.min(100, Math.max(0, Math.round(uploadProgress.progress)))}%
                    </span>
                  </div>
                  <div className="w-full bg-[#DCE6F2] rounded-full h-2.5 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        uploadProgress.statusMsg?.type === 'success'
                          ? 'bg-emerald-500'
                          : uploadProgress.statusMsg?.type === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-[#236BCE]'
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(4, Math.round(uploadProgress.progress)))}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-[#5A6B82] leading-relaxed">
                    {uploadProgress.statusMsg?.type === 'success'
                      ? `${uploadProgress.statusMsg.text} Returning to Home...`
                      : uploadProgress.statusMsg?.type === 'warning'
                        ? uploadProgress.statusMsg.text
                        : uploadProgress.stepLabel || `Publishing "${title}" automatically...`}
                  </p>
                </div>

                {uploadProgress.submitting && uploadProgress.onCancelUpload && (
                  <button
                    type="button"
                    onClick={uploadProgress.onCancelUpload}
                    className="w-full text-center text-xs text-[#5A6B82] hover:text-red-600 font-semibold py-1"
                  >
                    Pause / Cancel Upload
                  </button>
                )}

                {!uploadProgress.submitting && uploadProgress.statusMsg?.type === 'warning' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    {uploadProgress.statusMsg.canRetry && uploadProgress.onRetryUpload && (
                      <button
                        type="button"
                        onClick={uploadProgress.onRetryUpload}
                        className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-2.5 rounded-2xl text-xs inline-flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Retry Upload
                      </button>
                    )}
                    {uploadProgress.onClose && (
                      <button
                        type="button"
                        onClick={uploadProgress.onClose}
                        className="bg-[#F5F7FA] hover:bg-[#EAF0F8] border border-[#DCE6F2] text-[#071B3A] font-bold py-2.5 rounded-2xl text-xs"
                      >
                        Return to Form
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#236BCE]">
                  <ShieldCheck className="w-4 h-4" /> Proceeding to finalize your upload...
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
