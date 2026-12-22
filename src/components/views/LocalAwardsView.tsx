import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Trophy,
  Award,
  Crown,
  Sparkles,
  Users,
  Vote,
  MapPin,
  Search,
  Upload,
  CheckCircle2,
  XCircle,
  Loader2,
  Download,
  Share2,
  Copy,
  Check,
  X,
  Phone,
  Mail,
  UserPlus,
  ExternalLink,
  Calendar,
  AlertCircle,
  ShieldCheck,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import { useZedvevo, makeContentSlug } from '../../context/ZedvevoContext';
import { scrollWindowToTop } from '../../utils/refreshHelper';
import {
  AwardsCampaign,
  AwardCategory,
  AwardNominee,
  AwardReceipt,
  MobileMoneyNetwork,
} from '../../types';
import {
  uploadAwardNomineePhoto,
  registerAwardNomineeApi,
  pollAwardNomineeRegistrationStatus,
  initiatePublicAwardVoteApi,
  pollPublicAwardVoteStatus,
  fetchAwardReceiptApi,
  fetchPublicAwardsApi,
  syncAwardsLedgerApi,
} from '../../services/uploadService';
import awardsHeroFallback from '../../assets/images/hero_zedvevo_awards_1797167435757.jpg';
import { SmartImage } from '../SmartImage';

const MOBILE_NETWORKS: Array<{ id: MobileMoneyNetwork; label: string; hint: string }> = [
  { id: 'MTN Mobile Money', label: 'MTN MoMo', hint: '096 / 076' },
  { id: 'Airtel Money', label: 'Airtel Money', hint: '097 / 077' },
  { id: 'Zamtel Money', label: 'Zamtel Money', hint: '095 / 075' },
];

function formatZmw(amount: number): string {
  const clean = Number.isFinite(amount) ? amount : 0;
  return Number.isInteger(clean) ? `K${clean.toLocaleString()}` : `K${clean.toFixed(2)}`;
}

function getEffectiveNominationFee(campaign: AwardsCampaign | null, category: AwardCategory | null, defaultFee = 20): number {
  if (!campaign) return defaultFee;
  if (campaign.freeNominations || category?.freeNomination) return 0;
  if (category && typeof category.nominationFeeZmw === 'number') {
    return Math.max(0, category.nominationFeeZmw);
  }
  return Math.max(0, Number(campaign.nominationFeeZmw ?? defaultFee));
}

function getEffectiveVotePrice(campaign: AwardsCampaign | null, category: AwardCategory | null, defaultPrice = 5): number {
  if (!campaign) return defaultPrice;
  if (campaign.freeVoting || category?.freeVoting) return 0;
  if (category && typeof category.votePriceZmw === 'number') {
    return Math.max(0, category.votePriceZmw);
  }
  return Math.max(0, Number(campaign.votePriceZmw ?? defaultPrice));
}

function formatReceiptDate(value?: string): string {
  if (!value) return new Date().toLocaleString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

function downloadReceiptPng(receipt: AwardReceipt) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Navy backdrop
  const grad = ctx.createLinearGradient(0, 0, 960, 1120);
  grad.addColorStop(0, '#071B3A');
  grad.addColorStop(0.55, '#102D52');
  grad.addColorStop(1, '#071B3A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 960, 1120);

  // Inner white receipt card
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(56, 56, 848, 1008, 32);
  ctx.fill();

  // Header strip
  const headerGrad = ctx.createLinearGradient(56, 56, 904, 240);
  headerGrad.addColorStop(0, '#071B3A');
  headerGrad.addColorStop(1, '#236BCE');
  ctx.fillStyle = headerGrad;
  ctx.beginPath();
  ctx.roundRect(56, 56, 848, 196, [32, 32, 0, 0]);
  ctx.fill();

  ctx.fillStyle = '#8FB8FF';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('ZEDVEVO LOCAL AWARDS · OFFICIAL RECEIPT', 96, 118);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText(
    receipt.kind === 'nomination' ? 'Nominee Registration Verified' : 'Public Vote Confirmed',
    96,
    174
  );

  ctx.fillStyle = '#DBEAFE';
  ctx.font = '20px sans-serif';
  ctx.fillText(`Reference: ${receipt.paymentReference}`, 96, 218);

  const rows: Array<[string, string]> = [
    ['Status', receipt.status.toUpperCase()],
    ['Campaign', receipt.campaignTitle || 'Zedvevo Local Awards'],
    ['Category', receipt.categoryName || 'General'],
    ['Nominee', receipt.nomineeName || 'Nominee'],
    [
      receipt.kind === 'nomination' ? 'Entry Type' : 'Votes Recorded',
      receipt.kind === 'nomination' ? 'Official Award Nomination' : `${receipt.voteQuantity || 1} Vote(s)`,
    ],
    ['Amount Paid', `${formatZmw(receipt.amount)} ${receipt.currency || 'ZMW'}`],
    ['Payment Method', receipt.paymentMethod || 'Lipila Mobile Money'],
    ['Mobile / Account', receipt.maskedPhone || '—'],
    ['Gateway Ref', receipt.providerTransactionId || receipt.paymentReference],
    ['Verified At', formatReceiptDate(receipt.verifiedAt)],
  ];

  let y = 320;
  rows.forEach(([label, val]) => {
    ctx.fillStyle = '#5A6B82';
    ctx.font = 'bold 19px sans-serif';
    ctx.fillText(label, 96, y);

    ctx.fillStyle = '#071B3A';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(String(val).slice(0, 44), 380, y);

    ctx.strokeStyle = '#E8EEF6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(96, y + 22);
    ctx.lineTo(864, y + 22);
    ctx.stroke();

    y += 66;
  });

  ctx.fillStyle = '#5A6B82';
  ctx.font = '18px sans-serif';
  ctx.fillText('Powered by Zedvevo · Verified via Lipila Zambia Payment Gateway', 96, 1020);

  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `zedvevo-awards-receipt-${receipt.paymentReference}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export const LocalAwardsView: React.FC = () => {
  const {
    awardsCampaigns,
    awardCategories,
    awardNominees,
    awardSettings,
    isAdmin,
    shareContent,
    sharedRouteEntity,
    adminSaveAwardNominee,
    adminCastAwardVote,
  } = useZedvevo();

  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sharedAwardNotice, setSharedAwardNotice] = useState<string>('');

  // Detail & action modals
  const [profileNominee, setProfileNominee] = useState<AwardNominee | null>(null);
  const [voteNominee, setVoteNominee] = useState<AwardNominee | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);

  // Vote modal state
  const [voteQuantity, setVoteQuantity] = useState<number>(1);
  const [voterName, setVoterName] = useState('');
  const [votePhone, setVotePhone] = useState('');
  const [voteNetwork, setVoteNetwork] = useState<MobileMoneyNetwork>('MTN Mobile Money');
  const [voteSubmitting, setVoteSubmitting] = useState(false);
  const [votePendingRef, setVotePendingRef] = useState<string | null>(null);
  const [voteStatusMsg, setVoteStatusMsg] = useState<string>('');
  const [voteError, setVoteError] = useState<string>('');

  // Registration modal state
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regCategoryId, setRegCategoryId] = useState('');
  const [regLocation, setRegLocation] = useState('');
  const [regBio, setRegBio] = useState('');
  const [regPhotoUrl, setRegPhotoUrl] = useState('');
  const [regPromoUrl, setRegPromoUrl] = useState('');
  const [regInstagram, setRegInstagram] = useState('');
  const [regFacebook, setRegFacebook] = useState('');
  const [regTiktok, setRegTiktok] = useState('');
  const [regYoutube, setRegYoutube] = useState('');
  const [regNetwork, setRegNetwork] = useState<MobileMoneyNetwork>('MTN Mobile Money');
  const [regUploadingPhoto, setRegUploadingPhoto] = useState(false);
  const [regUploadingPromo, setRegUploadingPromo] = useState(false);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regPendingRef, setRegPendingRef] = useState<string | null>(null);
  const [regStatusMsg, setRegStatusMsg] = useState<string>('');
  const [regError, setRegError] = useState<string>('');

  // Receipt modal state
  const [activeReceipt, setActiveReceipt] = useState<AwardReceipt | null>(null);
  const [receiptLookupInput, setReceiptLookupInput] = useState('');
  const [receiptLookupLoading, setReceiptLookupLoading] = useState(false);
  const [receiptLookupError, setReceiptLookupError] = useState('');
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  // Instant optimistic confirmation state (prevents lag before Firestore snapshot pushes)
  const [optimisticVoteCredits, setOptimisticVoteCredits] = useState<
    Record<string, { baseline: number; added: number }>
  >({});
  const [optimisticNominees, setOptimisticNominees] = useState<AwardNominee[]>([]);
  const [instantConfirmBanner, setInstantConfirmBanner] = useState<{
    message: string;
    receipt: AwardReceipt | null;
  } | null>(null);

  // Live public server-ledger snapshot (merges unauthenticated public paid/free records immediately)
  const [publicAwardsData, setPublicAwardsData] = useState<{
    campaigns: AwardsCampaign[];
    categories: AwardCategory[];
    nominees: AwardNominee[];
  }>({ campaigns: [], categories: [], nominees: [] });

  const votePollRef = useRef<number | null>(null);
  const regPollRef = useRef<number | null>(null);
  const voteFinalizedRef = useRef<boolean>(false);
  const regFinalizedRef = useRef<boolean>(false);
  const adminSyncAttemptedRef = useRef<boolean>(false);

  const refreshPublicAwards = async () => {
    try {
      const data = await fetchPublicAwardsApi();
      setPublicAwardsData({
        campaigns: data.campaigns,
        categories: data.categories,
        nominees: data.nominees,
      });
    } catch {
      // Non-fatal: Firestore live snapshots remain active
    }
  };

  useEffect(() => {
    void refreshPublicAwards();
    const timer = window.setInterval(() => {
      void refreshPublicAwards();
    }, 10_000);
    const onRefresh = () => {
      void refreshPublicAwards();
    };
    window.addEventListener('zedvevo:data-refresh', onRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('zedvevo:data-refresh', onRefresh);
    };
  }, []);

  useEffect(() => {
    if (!isAdmin || adminSyncAttemptedRef.current) return;
    adminSyncAttemptedRef.current = true;
    void syncAwardsLedgerApi()
      .then((res) => {
        if ((res.syncedNominees || 0) > 0 || (res.syncedVotes || 0) > 0) {
          void refreshPublicAwards();
        }
      })
      .catch(() => {
        // Silent best-effort sync; admin can still use all live features
      });
  }, [isAdmin]);

  const mergedCampaigns = useMemo(() => {
    const byId = new Map<string, AwardsCampaign>();
    awardsCampaigns.forEach((c) => byId.set(c.id, c));
    publicAwardsData.campaigns.forEach((pc) => {
      const existing = byId.get(pc.id);
      if (!existing) {
        byId.set(pc.id, pc);
      } else {
        byId.set(pc.id, {
          ...existing,
          totalVotes: Math.max(Number(existing.totalVotes || 0), Number(pc.totalVotes || 0)),
          totalNominees: Math.max(Number(existing.totalNominees || 0), Number(pc.totalNominees || 0)),
        });
      }
    });
    return Array.from(byId.values());
  }, [awardsCampaigns, publicAwardsData.campaigns]);

  // Pick initial campaign (active first, then paused/closed)
  useEffect(() => {
    if (mergedCampaigns.length === 0) return;
    if (selectedCampaignId && mergedCampaigns.some((c) => c.id === selectedCampaignId)) return;
    const preferred =
      mergedCampaigns.find((c) => c.status === 'active') ||
      mergedCampaigns.find((c) => c.status === 'paused') ||
      mergedCampaigns[0];
    if (preferred) {
      setSelectedCampaignId(preferred.id);
    }
  }, [mergedCampaigns, selectedCampaignId]);

  // Auto-open shared receipt link if ?awardReceipt=... is present
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const refId = params.get('awardReceipt');
      if (refId) {
        setReceiptLookupLoading(true);
        void fetchAwardReceiptApi(refId)
          .then((r) => setActiveReceipt(r))
          .catch(() => {})
          .finally(() => setReceiptLookupLoading(false));
      }
    } catch {
      // Ignore query parse issues
    }
  }, []);

  useEffect(() => {
    return () => {
      if (votePollRef.current) window.clearInterval(votePollRef.current);
      if (regPollRef.current) window.clearInterval(regPollRef.current);
    };
  }, []);

  const selectedCampaign = useMemo(
    () => mergedCampaigns.find((c) => c.id === selectedCampaignId) || mergedCampaigns[0] || null,
    [mergedCampaigns, selectedCampaignId]
  );

  const campaignCategories = useMemo(() => {
    const byId = new Map<string, AwardCategory>();
    awardCategories
      .filter((c) => c.campaignId === selectedCampaign?.id)
      .forEach((c) => byId.set(c.id, c));
    publicAwardsData.categories
      .filter((c) => c.campaignId === selectedCampaign?.id)
      .forEach((pc) => {
        const existing = byId.get(pc.id);
        if (!existing) {
          byId.set(pc.id, pc);
        } else {
          byId.set(pc.id, {
            ...existing,
            totalVotes: Math.max(Number(existing.totalVotes || 0), Number(pc.totalVotes || 0)),
            nomineeCount: Math.max(Number(existing.nomineeCount || 0), Number(pc.nomineeCount || 0)),
          });
        }
      });
    return Array.from(byId.values()).sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)
    );
  }, [awardCategories, publicAwardsData.categories, selectedCampaign?.id]);

  useEffect(() => {
    if (selectedCategoryId !== 'all' && !campaignCategories.some((c) => c.id === selectedCategoryId)) {
      setSelectedCategoryId('all');
    }
    if (!regCategoryId || !campaignCategories.some((c) => c.id === regCategoryId)) {
      setRegCategoryId(campaignCategories[0]?.id || '');
    }
  }, [campaignCategories, selectedCategoryId, regCategoryId]);

  const approvedCampaignNominees = useMemo(() => {
    const firestoreById = new Map<string, AwardNominee>();
    awardNominees
      .filter((n) => n.campaignId === selectedCampaign?.id && n.status === 'approved')
      .forEach((n) => firestoreById.set(n.id, n));

    const publicById = new Map<string, AwardNominee>();
    publicAwardsData.nominees
      .filter((n) => n.campaignId === selectedCampaign?.id && n.status === 'approved')
      .forEach((n) => publicById.set(n.id, n));

    const allIds = new Set<string>([
      ...firestoreById.keys(),
      ...publicById.keys(),
      ...optimisticNominees.filter((n) => n.campaignId === selectedCampaign?.id).map((n) => n.id),
    ]);

    const result: AwardNominee[] = [];
    for (const id of allIds) {
      const fsDoc = firestoreById.get(id);
      const pubDoc = publicById.get(id);
      const optDoc = optimisticNominees.find((n) => n.id === id && n.campaignId === selectedCampaign?.id);
      const baseDoc = fsDoc ? { ...pubDoc, ...fsDoc } : pubDoc || optDoc;
      if (!baseDoc) continue;

      const fsVotes = fsDoc
        ? Math.max(0, Number(fsDoc.voteCount || 0) + Number(pubDoc?.ledgerBonusVotes || 0))
        : 0;
      const pubVotes = pubDoc ? Math.max(0, Number(pubDoc.voteCount || 0)) : 0;
      const fsTs = fsDoc ? Date.parse(String(fsDoc.updatedAt || '')) || 0 : 0;
      const pubTs = pubDoc ? Date.parse(String(pubDoc.updatedAt || '')) || 0 : 0;
      const backendVotes =
        fsDoc && pubDoc
          ? pubTs > fsTs
            ? pubVotes
            : fsTs > pubTs
              ? fsVotes
              : Math.max(fsVotes, pubVotes)
          : fsDoc
            ? fsVotes
            : Math.max(0, Number(baseDoc.voteCount || 0));

      const credit = optimisticVoteCredits[id];
      const effectiveVotes = credit
        ? Math.max(backendVotes, credit.baseline + credit.added)
        : backendVotes;

      result.push(
        effectiveVotes !== (baseDoc.voteCount || 0)
          ? { ...baseDoc, voteCount: effectiveVotes }
          : baseDoc
      );
    }

    return result.sort(
      (a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0) || a.name.localeCompare(b.name)
    );
  }, [awardNominees, publicAwardsData.nominees, optimisticNominees, optimisticVoteCredits, selectedCampaign?.id]);

  // Clear optimistic vote credits & draft nominees as soon as live backend data reflects them
  useEffect(() => {
    const creditEntries = Object.entries(optimisticVoteCredits);
    if (creditEntries.length > 0) {
      const confirmedIds: string[] = [];
      for (const [id, credit] of creditEntries) {
        const fsDoc = awardNominees.find((n) => n.id === id);
        const pubDoc = publicAwardsData.nominees.find((n) => n.id === id);
        const fsVotes = fsDoc
          ? Math.max(0, Number(fsDoc.voteCount || 0) + Number(pubDoc?.ledgerBonusVotes || 0))
          : 0;
        const pubVotes = pubDoc ? Math.max(0, Number(pubDoc.voteCount || 0)) : 0;
        const backendVotes =
          fsDoc && pubDoc ? Math.max(fsVotes, pubVotes) : fsDoc ? fsVotes : pubVotes;
        if (backendVotes >= credit.baseline + credit.added) {
          confirmedIds.push(id);
        }
      }
      if (confirmedIds.length > 0) {
        setOptimisticVoteCredits((prev) => {
          const next = { ...prev };
          confirmedIds.forEach((id) => delete next[id]);
          return next;
        });
      }
    }
    if (optimisticNominees.length > 0) {
      const knownIds = new Set([
        ...awardNominees.map((n) => n.id),
        ...publicAwardsData.nominees.map((n) => n.id),
      ]);
      const knownRefs = new Set(
        [...awardNominees, ...publicAwardsData.nominees]
          .map((n) => n.registrationReference)
          .filter(Boolean)
      );
      if (
        optimisticNominees.some(
          (n) => knownIds.has(n.id) || (n.registrationReference && knownRefs.has(n.registrationReference))
        )
      ) {
        setOptimisticNominees((prev) =>
          prev.filter(
            (n) => !knownIds.has(n.id) && !(n.registrationReference && knownRefs.has(n.registrationReference))
          )
        );
      }
    }
  }, [awardNominees, publicAwardsData.nominees, optimisticVoteCredits, optimisticNominees]);

  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    approvedCampaignNominees.forEach((n) => {
      map.set(n.categoryId, (map.get(n.categoryId) || 0) + (n.voteCount || 0));
    });
    return map;
  }, [approvedCampaignNominees]);

  const categoryRankMap = useMemo(() => {
    const ranks = new Map<string, number>();
    campaignCategories.forEach((cat) => {
      const catNoms = approvedCampaignNominees
        .filter((n) => n.categoryId === cat.id)
        .sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0));
      catNoms.forEach((nom, idx) => ranks.set(nom.id, idx + 1));
    });
    return ranks;
  }, [campaignCategories, approvedCampaignNominees]);

  const filteredNominees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return approvedCampaignNominees.filter((n) => {
      if (selectedCategoryId !== 'all' && n.categoryId !== selectedCategoryId) return false;
      if (!q) return true;
      const catName = campaignCategories.find((c) => c.id === n.categoryId)?.name || '';
      return (
        n.name.toLowerCase().includes(q) ||
        (n.location || '').toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q)
      );
    });
  }, [approvedCampaignNominees, selectedCategoryId, searchQuery, campaignCategories]);

  const publishedWinners = useMemo(() => {
    if (!selectedCampaign?.resultsPublished) return [];
    return campaignCategories
      .map((cat) => {
        const winner =
          approvedCampaignNominees.find((n) => n.id === cat.winnerNomineeId) ||
          approvedCampaignNominees.find((n) => n.categoryId === cat.id && n.isWinner);
        return winner ? { category: cat, winner } : null;
      })
      .filter((item): item is { category: AwardCategory; winner: AwardNominee } => Boolean(item));
  }, [selectedCampaign?.resultsPublished, campaignCategories, approvedCampaignNominees]);

  const totalCampaignVotes = useMemo(
    () =>
      Math.max(
        Number(selectedCampaign?.totalVotes || 0),
        approvedCampaignNominees.reduce((sum, n) => sum + (n.voteCount || 0), 0)
      ),
    [selectedCampaign?.totalVotes, approvedCampaignNominees]
  );

  // Vote helpers
  const openVoteModal = (nominee: AwardNominee) => {
    if (votePollRef.current) window.clearInterval(votePollRef.current);
    setVoteNominee(nominee);
    setVoteQuantity(1);
    setVoteError('');
    setVoteStatusMsg('');
    setVotePendingRef(null);
    setVoteSubmitting(false);
  };

  const voteNomineeCategory = useMemo(
    () => (voteNominee ? campaignCategories.find((c) => c.id === voteNominee.categoryId) || null : null),
    [voteNominee, campaignCategories]
  );

  const unitVotePriceZmw = useMemo(
    () => getEffectiveVotePrice(selectedCampaign, voteNomineeCategory, awardSettings.defaultVotePriceZmw ?? 5),
    [selectedCampaign, voteNomineeCategory, awardSettings.defaultVotePriceZmw]
  );

  const safeVoteQty = Math.max(1, Math.min(1000, Math.floor(Number(voteQuantity) || 1)));
  const totalVoteAmountZmw = isAdmin ? 0 : Number((unitVotePriceZmw * safeVoteQty).toFixed(2));

  const finalizeVoteSuccess = (
    targetNominee: AwardNominee,
    qty: number,
    receipt: AwardReceipt | null
  ) => {
    if (voteFinalizedRef.current) return;
    voteFinalizedRef.current = true;
    if (votePollRef.current) window.clearInterval(votePollRef.current);
    setVoteSubmitting(false);
    setVotePendingRef(null);
    setVoteNominee(null);

    setOptimisticVoteCredits((prev) => {
      const existing = prev[targetNominee.id];
      const currentLiveCount =
        approvedCampaignNominees.find((n) => n.id === targetNominee.id)?.voteCount ??
        targetNominee.voteCount ??
        0;
      const baseline = existing ? existing.baseline : currentLiveCount;
      const added = (existing ? existing.added : 0) + Math.max(1, qty);
      return {
        ...prev,
        [targetNominee.id]: { baseline, added },
      };
    });

    setInstantConfirmBanner({
      message: `${qty} vote${qty > 1 ? 's' : ''} counted immediately for ${targetNominee.name}!`,
      receipt,
    });
    void refreshPublicAwards();
    scrollWindowToTop();
  };

  const checkVoteOnce = async (
    referenceId: string,
    targetNominee: AwardNominee,
    qty: number
  ) => {
    try {
      const res = await pollPublicAwardVoteStatus(referenceId);
      if (res.status === 'paid') {
        finalizeVoteSuccess(targetNominee, qty, res.receipt || null);
      } else if (['failed', 'insufficient_funds', 'declined', 'cancelled', 'timeout'].includes(res.status)) {
        if (votePollRef.current) window.clearInterval(votePollRef.current);
        setVoteSubmitting(false);
        setVotePendingRef(null);
        setVoteError(res.message || 'Vote payment did not complete. Please try again.');
      } else {
        setVoteStatusMsg(res.message || 'Waiting for your Mobile Money PIN approval...');
      }
    } catch (err) {
      setVoteStatusMsg(err instanceof Error ? err.message : 'Checking vote payment status...');
    }
  };

  const handleSubmitVote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaign || !voteNominee) return;
    const targetNominee = voteNominee;
    const qty = safeVoteQty;
    setVoteError('');
    voteFinalizedRef.current = false;

    if (!isAdmin && totalVoteAmountZmw > 0 && votePhone.replace(/\D/g, '').length < 9) {
      setVoteError('Please enter a valid Zambian Mobile Money number (e.g. 0977123456).');
      return;
    }

    setVoteSubmitting(true);
    setVoteStatusMsg(
      isAdmin
        ? 'Counting admin vote immediately (free access)...'
        : totalVoteAmountZmw === 0
          ? 'Recording your free vote...'
          : `Sending ${formatZmw(totalVoteAmountZmw)} Lipila prompt to ${votePhone}...`
    );

    try {
      if (isAdmin) {
        const direct = await adminCastAwardVote({
          campaignId: selectedCampaign.id,
          categoryId: targetNominee.categoryId,
          nomineeId: targetNominee.id,
          voteQuantity: qty,
        });
        const adminReceipt: AwardReceipt = {
          paymentReference: direct.paymentReference,
          kind: 'vote',
          campaignId: selectedCampaign.id,
          campaignTitle: selectedCampaign.title,
          categoryId: targetNominee.categoryId,
          categoryName: voteNomineeCategory?.name || 'Category',
          nomineeId: targetNominee.id,
          nomineeName: targetNominee.name,
          voteQuantity: qty,
          amount: 0,
          currency: 'ZMW',
          paymentMethod: 'Admin Free Access',
          status: 'paid',
          verifiedAt: new Date().toISOString(),
        };
        finalizeVoteSuccess(targetNominee, qty, adminReceipt);
        return;
      }

      const res = await initiatePublicAwardVoteApi({
        campaignId: selectedCampaign.id,
        categoryId: targetNominee.categoryId,
        nomineeId: targetNominee.id,
        voteQuantity: qty,
        phoneNumber: votePhone.trim() || undefined,
        paymentMethod: voteNetwork,
        voterName: voterName.trim() || undefined,
      });

      if (res.status === 'paid') {
        finalizeVoteSuccess(targetNominee, qty, res.receipt || null);
        return;
      }

      setVotePendingRef(res.paymentReference);
      setVoteStatusMsg(res.message || 'Approve the Mobile Money PIN prompt on your phone.');

      if (votePollRef.current) window.clearInterval(votePollRef.current);
      let attempts = 0;
      window.setTimeout(() => {
        if (!voteFinalizedRef.current) void checkVoteOnce(res.paymentReference, targetNominee, qty);
      }, 500);
      votePollRef.current = window.setInterval(() => {
        attempts += 1;
        if (attempts > 60) {
          if (votePollRef.current) window.clearInterval(votePollRef.current);
          setVoteSubmitting(false);
          setVoteStatusMsg('Still waiting on network confirmation. Click "Check Status Now" after entering your PIN.');
          return;
        }
        void checkVoteOnce(res.paymentReference, targetNominee, qty);
      }, 1000);
    } catch (err) {
      setVoteSubmitting(false);
      setVoteError(err instanceof Error ? err.message : 'Unable to process vote payment.');
    }
  };

  // Registration helpers
  const regCategory = useMemo(
    () => campaignCategories.find((c) => c.id === regCategoryId) || null,
    [campaignCategories, regCategoryId]
  );

  const rawRegFeeZmw = useMemo(
    () => getEffectiveNominationFee(selectedCampaign, regCategory, awardSettings.defaultNominationFeeZmw ?? 20),
    [selectedCampaign, regCategory, awardSettings.defaultNominationFeeZmw]
  );
  const effectiveRegFeeZmw = isAdmin ? 0 : rawRegFeeZmw;

  const openRegistrationModal = () => {
    if (regPollRef.current) window.clearInterval(regPollRef.current);
    setRegError('');
    setRegStatusMsg('');
    setRegPendingRef(null);
    setRegSubmitting(false);
    regFinalizedRef.current = false;
    if (!regCategoryId && campaignCategories[0]) {
      setRegCategoryId(campaignCategories[0].id);
    }
    setShowRegisterModal(true);
  };

  const handleUploadNomineePhoto = async (file: File | undefined, target: 'photo' | 'promo') => {
    if (!file) return;
    if (target === 'photo') setRegUploadingPhoto(true);
    else setRegUploadingPromo(true);
    setRegError('');
    try {
      const res = await uploadAwardNomineePhoto(file);
      if (target === 'photo') setRegPhotoUrl(res.url);
      else setRegPromoUrl(res.url);
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      if (target === 'photo') setRegUploadingPhoto(false);
      else setRegUploadingPromo(false);
    }
  };

  const finalizeRegistrationSuccess = (
    draftNominee: AwardNominee,
    receipt: AwardReceipt | null
  ) => {
    if (regFinalizedRef.current) return;
    regFinalizedRef.current = true;
    if (regPollRef.current) window.clearInterval(regPollRef.current);
    setRegSubmitting(false);
    setRegPendingRef(null);
    setShowRegisterModal(false);

    setOptimisticNominees((prev) => {
      if (prev.some((n) => n.id === draftNominee.id)) return prev;
      return [draftNominee, ...prev];
    });
    setSelectedCategoryId(draftNominee.categoryId);

    const catName =
      campaignCategories.find((c) => c.id === draftNominee.categoryId)?.name || 'their category';
    setInstantConfirmBanner({
      message: `${draftNominee.name} is now live in ${catName}!`,
      receipt,
    });
    void refreshPublicAwards();
    scrollWindowToTop();

    setRegName('');
    setRegBio('');
    setRegPhotoUrl('');
    setRegPromoUrl('');
  };

  const checkRegistrationOnce = async (
    referenceId: string,
    draftTemplate: AwardNominee
  ) => {
    try {
      const res = await pollAwardNomineeRegistrationStatus(referenceId);
      if (res.status === 'paid') {
        const finalizedNominee: AwardNominee = {
          ...draftTemplate,
          id: res.receipt?.nomineeId || draftTemplate.id,
          status: 'approved',
          paymentStatus: 'paid',
          registrationReference: referenceId,
        };
        finalizeRegistrationSuccess(finalizedNominee, res.receipt || null);
      } else if (['failed', 'insufficient_funds', 'declined', 'cancelled', 'timeout'].includes(res.status)) {
        if (regPollRef.current) window.clearInterval(regPollRef.current);
        setRegSubmitting(false);
        setRegPendingRef(null);
        setRegError(res.message || 'Nomination registration payment was not completed.');
      } else {
        setRegStatusMsg(res.message || 'Waiting for your Mobile Money PIN approval...');
      }
    } catch (err) {
      setRegStatusMsg(err instanceof Error ? err.message : 'Checking payment status...');
    }
  };

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaign || !regCategoryId) {
      setRegError('Please select a valid awards category.');
      return;
    }
    if (!regName.trim()) {
      setRegError('Full name or stage name is required.');
      return;
    }
    if (!isAdmin && regPhone.replace(/\D/g, '').length < 9) {
      setRegError('Please enter a valid Zambian mobile phone number.');
      return;
    }
    if (!regBio.trim()) {
      setRegError('Please provide a brief nominee biography.');
      return;
    }

    const draftTemplate: AwardNominee = {
      id: `nom_pending_${Date.now()}`,
      campaignId: selectedCampaign.id,
      categoryId: regCategoryId,
      name: regName.trim(),
      bio: regBio.trim(),
      photoUrl: regPhotoUrl.trim() || undefined,
      promoImageUrl: regPromoUrl.trim() || undefined,
      location: regLocation.trim() || 'Zambia',
      socialLinks: {
        instagram: regInstagram.trim() || undefined,
        facebook: regFacebook.trim() || undefined,
        tiktok: regTiktok.trim() || undefined,
        youtube: regYoutube.trim() || undefined,
      },
      status: 'approved',
      paymentStatus: effectiveRegFeeZmw === 0 ? 'free' : 'paid',
      voteCount: 0,
      isWinner: false,
      createdAt: new Date().toISOString(),
    };

    setRegError('');
    setRegSubmitting(true);
    regFinalizedRef.current = false;
    setRegStatusMsg(
      isAdmin
        ? 'Publishing nominee directly into category (free admin access)...'
        : effectiveRegFeeZmw === 0
          ? 'Submitting free nomination & publishing profile...'
          : `Sending ${formatZmw(effectiveRegFeeZmw)} Lipila prompt to ${regPhone}...`
    );

    try {
      if (isAdmin) {
        const paymentReference = `ZED-ADMIN-NOM-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const savedId = await adminSaveAwardNominee({
          campaignId: selectedCampaign.id,
          categoryId: regCategoryId,
          name: regName.trim(),
          bio: regBio.trim(),
          photoUrl: regPhotoUrl.trim() || '',
          promoImageUrl: regPromoUrl.trim() || '',
          location: regLocation.trim() || 'Zambia',
          phoneNumber: regPhone.trim() || 'Admin',
          email: regEmail.trim() || '',
          socialLinks: draftTemplate.socialLinks,
          status: 'approved',
          paymentStatus: 'free',
          registrationReference: paymentReference,
          amountPaidZmw: 0,
          voteCount: 0,
          isWinner: false,
        });
        const catName =
          campaignCategories.find((c) => c.id === regCategoryId)?.name || 'Category';
        const adminReceipt: AwardReceipt = {
          paymentReference,
          kind: 'nomination',
          campaignId: selectedCampaign.id,
          campaignTitle: selectedCampaign.title,
          categoryId: regCategoryId,
          categoryName: catName,
          nomineeId: savedId,
          nomineeName: regName.trim(),
          amount: 0,
          currency: 'ZMW',
          paymentMethod: 'Admin Free Access',
          status: 'paid',
          verifiedAt: new Date().toISOString(),
        };
        finalizeRegistrationSuccess(
          {
            ...draftTemplate,
            id: savedId,
            registrationReference: paymentReference,
            paymentStatus: 'free',
          },
          adminReceipt
        );
        return;
      }

      const res = await registerAwardNomineeApi({
        campaignId: selectedCampaign.id,
        categoryId: regCategoryId,
        fullName: regName.trim(),
        phoneNumber: regPhone.trim() || (isAdmin ? 'Admin' : ''),
        email: regEmail.trim() || undefined,
        bio: regBio.trim(),
        location: regLocation.trim() || undefined,
        photoUrl: regPhotoUrl.trim() || undefined,
        promoImageUrl: regPromoUrl.trim() || undefined,
        socialLinks: draftTemplate.socialLinks,
        paymentMethod: regNetwork,
      });

      if (res.status === 'paid') {
        finalizeRegistrationSuccess(
          {
            ...draftTemplate,
            id: res.nomineeId || res.receipt?.nomineeId || draftTemplate.id,
            registrationReference: res.paymentReference,
          },
          res.receipt || null
        );
        return;
      }

      setRegPendingRef(res.paymentReference);
      setRegStatusMsg(res.message || 'Approve the Mobile Money PIN prompt on your phone to publish your nomination.');

      const pendingDraft: AwardNominee = {
        ...draftTemplate,
        id: res.nomineeId || draftTemplate.id,
        registrationReference: res.paymentReference,
      };
      if (regPollRef.current) window.clearInterval(regPollRef.current);
      let attempts = 0;
      window.setTimeout(() => {
        if (!regFinalizedRef.current) void checkRegistrationOnce(res.paymentReference, pendingDraft);
      }, 500);
      regPollRef.current = window.setInterval(() => {
        attempts += 1;
        if (attempts > 60) {
          if (regPollRef.current) window.clearInterval(regPollRef.current);
          setRegSubmitting(false);
          setRegStatusMsg('Still awaiting Mobile Money confirmation. Click "Check Payment Status" once you approve.');
          return;
        }
        void checkRegistrationOnce(res.paymentReference, pendingDraft);
      }, 1000);
    } catch (err) {
      setRegSubmitting(false);
      setRegError(err instanceof Error ? err.message : 'Registration submission failed.');
    }
  };

  const handleLookupReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const ref = receiptLookupInput.trim();
    if (!ref) return;
    setReceiptLookupError('');
    setReceiptLookupLoading(true);
    try {
      const receipt = await fetchAwardReceiptApi(ref);
      if (receipt) {
        setActiveReceipt(receipt);
      } else {
        setReceiptLookupError('Receipt reference not found.');
      }
    } catch (err) {
      setReceiptLookupError(err instanceof Error ? err.message : 'Receipt not found.');
    } finally {
      setReceiptLookupLoading(false);
    }
  };

  const handleShareReceipt = async (receipt: AwardReceipt) => {
    const shareUrl = `${window.location.origin}/?tab=awards&awardReceipt=${encodeURIComponent(receipt.paymentReference)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `Zedvevo Local Awards Receipt — ${receipt.nomineeName}`,
          text: `${receipt.kind === 'nomination' ? 'Verified Nominee Registration' : `Verified ${receipt.voteQuantity} Vote(s)`} for ${receipt.nomineeName} (${formatZmw(receipt.amount)}).`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2500);
    } catch {
      // Ignore clipboard restriction
    }
  };

  useEffect(() => {
    if (!sharedRouteEntity) return;
    if (sharedRouteEntity.type === 'awards' && mergedCampaigns.length > 0) {
      const found = mergedCampaigns.find((c) => c.id === sharedRouteEntity.id);
      if (found) setSelectedCampaignId(found.id);
    } else if (sharedRouteEntity.type === 'nominee') {
      const allNominees = [...awardNominees, ...publicAwardsData.nominees];
      const foundNom = allNominees.find((n) => n.id === sharedRouteEntity.id);
      if (foundNom) {
        if (foundNom.campaignId) setSelectedCampaignId(foundNom.campaignId);
        setProfileNominee(foundNom);
      }
    }
  }, [sharedRouteEntity, mergedCampaigns, awardNominees, publicAwardsData.nominees]);

  const handleShareNominee = async (nom: AwardNominee) => {
    const categoryName =
      awardCategories.find((c) => c.id === nom.categoryId)?.name || 'Zedvevo Local Awards';
    const slug = makeContentSlug(nom.name, nom.id);
    const res = await shareContent({
      type: 'nominee',
      id: nom.id,
      slug,
      title: nom.name,
      description:
        nom.bio || `Vote for ${nom.name} in ${categoryName} at the Zedvevo Local Awards!`,
      imageUrl: nom.photoUrl || selectedCampaign?.bannerUrl,
      categoryName,
      authorName: selectedCampaign?.title || 'Zedvevo Local Awards',
    });
    setSharedAwardNotice(res.method === 'clipboard' ? `Nominee link copied: ${res.url}` : `Shared ${nom.name}!`);
    setTimeout(() => setSharedAwardNotice(''), 2800);
  };

  const handleShareCampaign = async () => {
    const slug = selectedCampaign ? makeContentSlug(selectedCampaign.title, selectedCampaign.id) : '';
    const res = await shareContent({
      type: 'awards',
      id: selectedCampaign?.id || 'awards',
      slug,
      title: selectedCampaign?.title || 'Zedvevo Local Awards',
      description:
        selectedCampaign?.description || 'Vote for your favorite Zambian artists & creators on Zedvevo Local Awards.',
      imageUrl: selectedCampaign?.bannerUrl,
      authorName: 'Zedvevo Local Awards',
    });
    setSharedAwardNotice(res.method === 'clipboard' ? `Awards link copied: ${res.url}` : 'Awards link ready to share!');
    setTimeout(() => setSharedAwardNotice(''), 2800);
  };

  const canRegisterNow = Boolean(
    selectedCampaign &&
      selectedCampaign.status === 'active' &&
      selectedCampaign.registrationEnabled !== false &&
      campaignCategories.length > 0
  );

  const canVoteNow = Boolean(selectedCampaign && selectedCampaign.status === 'active');

  return (
    <div className="max-w-7xl mx-auto px-4 pt-4 pb-36 space-y-8">
      {/* Campaign Switcher (when multiple campaigns exist) */}
      {awardsCampaigns.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {awardsCampaigns.map((camp) => {
            const active = camp.id === selectedCampaign?.id;
            return (
              <button
                key={camp.id}
                type="button"
                onClick={() => setSelectedCampaignId(camp.id)}
                className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-all border flex items-center gap-2 ${
                  active
                    ? 'bg-[#071B3A] text-white border-[#071B3A] shadow-md'
                    : 'bg-white text-[#142238] border-[#DCE6F2] hover:bg-[#EDF3FC]'
                }`}
              >
                <Trophy className={`w-3.5 h-3.5 ${active ? 'text-amber-400' : 'text-[#236BCE]'}`} />
                {camp.title}
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase ${
                    camp.status === 'active'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : camp.status === 'paused'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-500/20 text-slate-300'
                  }`}
                >
                  {camp.status}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Hero Section — Zedvevo Blue/Navy 3D Glassmorphism */}
      <section className="relative rounded-[28px] overflow-hidden shadow-xl bg-[#071B3A] text-white">
        <SmartImage
          src={selectedCampaign?.bannerUrl || awardsHeroFallback}
          alt={selectedCampaign?.title || 'Zedvevo Local Awards'}
          priority
          fallbackType="banner"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="relative z-10 bg-gradient-to-br from-[#071B3A]/95 via-[#102D52]/85 to-[#236BCE]/75 p-6 md:p-10">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 bg-[#236BCE] text-white text-xs font-bold px-3 py-1 rounded-xl shadow">
                  <Trophy className="w-3.5 h-3.5 text-amber-300" /> Zedvevo Local Awards
                </span>
                {selectedCampaign && (
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-xl border ${
                      selectedCampaign.status === 'active'
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                        : selectedCampaign.status === 'paused'
                          ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                          : 'bg-white/10 text-blue-100 border-white/20'
                    }`}
                  >
                    {selectedCampaign.status === 'active'
                      ? selectedCampaign.registrationEnabled === false
                        ? 'Voting Live · Nominations Closed'
                        : 'Voting & Nominations Live'
                      : selectedCampaign.status === 'paused'
                        ? 'Voting Paused'
                        : 'Voting Closed'}
                  </span>
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-extrabold leading-tight text-balance">
                {selectedCampaign?.title || 'Celebrate Local Talent & Vote Without Logging In'}
              </h1>

              <p className="text-xs sm:text-sm text-blue-100 leading-relaxed max-w-xl">
                {selectedCampaign?.description ||
                  'Support your favorite local artists, creators, producers, DJs, and rising stars across Zambia with instant Mobile Money voting and verified nominee registration.'}
              </p>

              {selectedCampaign && (selectedCampaign.startDate || selectedCampaign.endDate) && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-blue-200 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#8FB8FF]" />
                    {selectedCampaign.startDate || 'Open Now'} — {selectedCampaign.endDate || 'Ongoing'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                    No Login Required to Vote
                  </span>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!canRegisterNow}
                  onClick={openRegistrationModal}
                  className={`font-bold text-xs sm:text-sm px-5 py-3 rounded-2xl inline-flex items-center gap-2 shadow-lg transition-all ${
                    canRegisterNow
                      ? 'bg-[#236BCE] hover:bg-[#1D5BB3] text-white shadow-[#236BCE]/35 active:scale-95'
                      : 'bg-white/15 text-blue-200 cursor-not-allowed'
                  }`}
                >
                  <UserPlus className="w-4 h-4" />
                  {canRegisterNow
                    ? `Register as Nominee (${
                        isAdmin
                          ? 'Free · Admin'
                          : selectedCampaign?.freeNominations
                            ? 'Free'
                            : formatZmw(selectedCampaign?.nominationFeeZmw ?? awardSettings.defaultNominationFeeZmw ?? 20)
                      })`
                    : selectedCampaign?.status === 'closed' || selectedCampaign?.registrationEnabled === false
                      ? 'Nominations Closed'
                      : 'Nominations Unavailable'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('awards-nominees-board');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="bg-white/15 hover:bg-white/25 text-white font-semibold text-xs sm:text-sm px-5 py-3 rounded-2xl inline-flex items-center gap-2 transition-colors"
                >
                  <Vote className="w-4 h-4" />
                  Browse Nominees &amp; Vote
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareCampaign()}
                  className="bg-white/15 hover:bg-white/25 text-white font-semibold text-xs sm:text-sm px-4 py-3 rounded-2xl inline-flex items-center gap-2 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  Share Awards
                </button>
              </div>
              {sharedAwardNotice && (
                <p className="text-xs font-semibold text-emerald-200 bg-emerald-500/20 border border-emerald-300/30 rounded-xl px-3 py-1.5 inline-block">
                  {sharedAwardNotice}
                </p>
              )}
            </div>

            {/* Live Statistics Glass Panel */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:w-[390px] shrink-0">
              <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-3.5 text-center">
                <p className="text-[11px] font-semibold text-blue-200">Total Votes</p>
                <p className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-0.5">
                  {totalCampaignVotes.toLocaleString()}
                </p>
              </div>
              <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-3.5 text-center">
                <p className="text-[11px] font-semibold text-blue-200">Categories</p>
                <p className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-0.5">
                  {campaignCategories.length}
                </p>
              </div>
              <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-3.5 text-center">
                <p className="text-[11px] font-semibold text-blue-200">Nominees</p>
                <p className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-0.5">
                  {approvedCampaignNominees.length}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* No Campaigns Empty State */}
      {!selectedCampaign && (
        <div className="ios-card p-10 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#EDF3FC] text-[#236BCE] flex items-center justify-center mx-auto">
            <Trophy className="w-7 h-7" />
          </div>
          <h2 className="font-display text-xl font-extrabold text-[#071B3A]">
            Local Awards Launching Soon
          </h2>
          <p className="text-sm text-[#5A6B82] max-w-md mx-auto">
            No active awards campaigns right now. Check back soon for the upcoming season.
          </p>
        </div>
      )}

      {/* Official Winners Showcase (when Admin Publishes Results) */}
      {selectedCampaign && publishedWinners.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-extrabold text-[#071B3A] flex items-center gap-2">
              <Crown className="w-6 h-6 text-amber-500" /> Official Award Winners
            </h2>
            <span className="text-xs font-bold text-[#236BCE] bg-[#EDF3FC] px-3 py-1 rounded-xl">
              Verified Final Results
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {publishedWinners.map(({ category, winner }) => (
              <div
                key={`win_${category.id}`}
                className="ios-card p-4 bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#1A4380] text-white border border-[#236BCE]/40 shadow-lg flex items-center gap-4"
              >
                <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-white/10 shrink-0 ring-2 ring-amber-400">
                  {winner.photoUrl ? (
                    <SmartImage
                      src={winner.photoUrl}
                      alt={winner.name}
                      fallbackType="avatar"
                      fallbackLabel={winner.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xl font-extrabold">
                      {winner.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                    <Crown className="w-3 h-3" /> Winner · {category.name}
                  </span>
                  <h3 className="font-display text-base font-extrabold truncate mt-0.5">{winner.name}</h3>
                  <p className="text-xs text-blue-200 tabular-nums mt-0.5">
                    {winner.voteCount.toLocaleString()} confirmed votes
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Instant Confirmation Banner (shown after payment card closes automatically) */}
      {instantConfirmBanner && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5 text-emerald-900 text-xs sm:text-sm font-bold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{instantConfirmBanner.message}</span>
          </div>
          <div className="flex items-center gap-2">
            {instantConfirmBanner.receipt && (
              <button
                type="button"
                onClick={() => setActiveReceipt(instantConfirmBanner.receipt)}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Receipt className="w-3.5 h-3.5" /> View Receipt
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss confirmation"
              onClick={() => setInstantConfirmBanner(null)}
              className="w-7 h-7 rounded-full bg-white text-emerald-700 border border-emerald-200 flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Categories, Search & Nominees Board */}
      {selectedCampaign && (
        <section id="awards-nominees-board" className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-extrabold text-[#071B3A] flex items-center gap-2">
                <Award className="w-5 h-5 text-[#236BCE]" /> Categories &amp; Live Leaderboard
              </h2>
              <p className="text-xs text-[#5A6B82] mt-0.5">
                Every vote is verified in real time through Lipila Mobile Money before being added to the tally.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial sm:w-64">
                <Search className="w-4 h-4 text-[#5A6B82] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search nominee or city..."
                  className="w-full pl-9 pr-3 py-2.5 bg-white border border-[#DCE6F2] rounded-2xl text-xs font-medium text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                />
              </div>

              <form onSubmit={handleLookupReceipt} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={receiptLookupInput}
                  onChange={(e) => setReceiptLookupInput(e.target.value)}
                  placeholder="Receipt Ref (ZED-VOTE-...)"
                  className="w-40 sm:w-44 px-3 py-2.5 bg-white border border-[#DCE6F2] rounded-2xl text-xs font-medium text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                />
                <button
                  type="submit"
                  disabled={receiptLookupLoading || !receiptLookupInput.trim()}
                  className="px-3 py-2.5 rounded-2xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {receiptLookupLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Receipt className="w-3.5 h-3.5" />}
                  Receipt
                </button>
              </form>
            </div>
          </div>

          {receiptLookupError && (
            <p className="text-xs font-semibold text-rose-600 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" /> {receiptLookupError}
            </p>
          )}

          {/* Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-all border ${
                selectedCategoryId === 'all'
                  ? 'bg-[#071B3A] text-white border-[#071B3A] shadow-sm'
                  : 'bg-white text-[#4D617C] border-[#DCE6F2] hover:bg-[#F5F7FA]'
              }`}
            >
              All Categories ({approvedCampaignNominees.length})
            </button>
            {campaignCategories.map((cat) => {
              const active = selectedCategoryId === cat.id;
              const count = approvedCampaignNominees.filter((n) => n.categoryId === cat.id).length;
              const catVotePrice = getEffectiveVotePrice(selectedCampaign, cat, awardSettings.defaultVotePriceZmw ?? 5);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-all border flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#071B3A] text-white border-[#071B3A] shadow-sm'
                      : 'bg-white text-[#4D617C] border-[#DCE6F2] hover:bg-[#F5F7FA]'
                  }`}
                >
                  <span>{cat.name}</span>
                  <span className={`text-[10px] tabular-nums ${active ? 'text-[#8FB8FF]' : 'text-[#5A6B82]'}`}>
                    ({count}) · {catVotePrice === 0 ? 'Free' : `${formatZmw(catVotePrice)}/vote`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Nominees Grid */}
          {filteredNominees.length === 0 ? (
            <div className="ios-card p-10 text-center space-y-3">
              <Users className="w-10 h-10 text-[#236BCE] mx-auto" />
              <h3 className="font-display text-base font-extrabold text-[#071B3A]">
                No Approved Nominees Yet
              </h3>
              <p className="text-xs text-[#5A6B82] max-w-md mx-auto">
                Be the first artist or creator to enter this category.
              </p>
              {canRegisterNow && (
                <button
                  type="button"
                  onClick={openRegistrationModal}
                  className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold text-xs px-5 py-2.5 rounded-2xl inline-flex items-center gap-2"
                >
                  <UserPlus className="w-4 h-4" /> Register as Nominee
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredNominees.map((nom) => {
                const cat = campaignCategories.find((c) => c.id === nom.categoryId) || null;
                const rank = categoryRankMap.get(nom.id) || 1;
                const catVotesTotal = categoryTotals.get(nom.categoryId) || 0;
                const sharePct = catVotesTotal > 0 ? Math.round(((nom.voteCount || 0) / catVotesTotal) * 100) : 0;
                const votePrice = getEffectiveVotePrice(selectedCampaign, cat, awardSettings.defaultVotePriceZmw ?? 5);
                const isWinner = Boolean(nom.isWinner || (cat?.winnerNomineeId && cat.winnerNomineeId === nom.id));

                return (
                  <article
                    key={nom.id}
                    className={`ios-card p-4 card-3d flex flex-col justify-between transition-all ${
                      isWinner ? 'ring-2 ring-amber-400 shadow-lg' : ''
                    }`}
                  >
                    <div>
                      <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#071B3A] mb-3.5">
                        {nom.photoUrl ? (
                          <SmartImage
                            src={nom.photoUrl}
                            alt={nom.name}
                            fallbackType="avatar"
                            fallbackLabel={nom.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#071B3A] to-[#236BCE] text-4xl font-extrabold text-white">
                            {nom.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#071B3A]/90 to-transparent" />
                        <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-xl bg-[#071B3A]/90 text-white text-[11px] font-extrabold tabular-nums">
                          #{rank}
                        </span>
                        {isWinner && (
                          <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-xl bg-amber-400 text-[#071B3A] text-[10px] font-extrabold inline-flex items-center gap-1 shadow">
                            <Crown className="w-3 h-3" /> Winner
                          </span>
                        )}
                        <span className="absolute bottom-2.5 left-2.5 right-2.5 text-[11px] font-bold text-blue-100 truncate">
                          {cat?.name || 'Award Category'}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-base font-extrabold text-[#071B3A] leading-snug line-clamp-1">
                          {nom.name}
                        </h3>
                        <span className="text-xs font-extrabold text-[#236BCE] tabular-nums shrink-0">
                          {(nom.voteCount || 0).toLocaleString()} votes
                        </span>
                      </div>

                      {nom.location && (
                        <p className="text-[11px] text-[#5A6B82] flex items-center gap-1 mt-1 truncate">
                          <MapPin className="w-3 h-3 text-[#236BCE] shrink-0" /> {nom.location}
                        </p>
                      )}

                      {nom.bio && (
                        <p className="text-xs text-[#4D617C] mt-2 line-clamp-2 leading-relaxed">
                          {nom.bio}
                        </p>
                      )}

                      {/* Live Vote Share Bar */}
                      <div className="mt-3 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#5A6B82]">
                          <span>Category Share</span>
                          <span className="tabular-nums font-bold text-[#071B3A]">{sharePct}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-[#EAF0F8] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#071B3A] to-[#236BCE] transition-all duration-500"
                            style={{ width: `${Math.max(sharePct > 0 ? 4 : 0, sharePct)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#E8EEF6] flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setProfileNominee(nom)}
                        className="px-3 py-2.5 rounded-xl bg-[#F5F7FA] hover:bg-[#EAF0F8] text-[#071B3A] text-xs font-bold transition-colors"
                      >
                        Profile
                      </button>
                      <button
                        type="button"
                        aria-label={`Share ${nom.name}`}
                        onClick={() => void handleShareNominee(nom)}
                        className="p-2.5 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#236BCE] transition-colors shrink-0"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={!canVoteNow}
                        onClick={() => openVoteModal(nom)}
                        className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                          canVoteNow
                            ? 'bg-[#071B3A] hover:bg-[#236BCE] text-white shadow-sm'
                            : 'bg-[#E8EEF6] text-[#5A6B82] cursor-not-allowed'
                        }`}
                      >
                        <Vote className="w-3.5 h-3.5" />
                        {canVoteNow
                          ? `Vote (${votePrice === 0 ? 'Free' : formatZmw(votePrice)})`
                          : selectedCampaign.status === 'paused'
                            ? 'Paused'
                            : 'Closed'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Nominee Profile Modal */}
      {profileNominee && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="ios-sheet max-w-lg w-full overflow-hidden my-auto">
            <div className="relative h-56 bg-[#071B3A]">
              <SmartImage
                src={profileNominee.promoImageUrl || profileNominee.photoUrl || awardsHeroFallback}
                alt={profileNominee.name}
                priority
                fallbackType="banner"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#071B3A] via-[#071B3A]/35 to-transparent" />
              <button
                type="button"
                aria-label="Close nominee profile"
                onClick={() => setProfileNominee(null)}
                className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/90 text-[#071B3A] flex items-center justify-center shadow"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="absolute bottom-4 left-5 right-5 flex items-end gap-3">
                {profileNominee.photoUrl && (
                  <SmartImage
                    src={profileNominee.photoUrl}
                    alt={profileNominee.name}
                    fallbackType="avatar"
                    fallbackLabel={profileNominee.name}
                    className="w-16 h-16 rounded-2xl object-cover ring-2 ring-white shadow-lg"
                  />
                )}
                <div className="text-white min-w-0">
                  <p className="text-[11px] font-bold text-[#8FB8FF] truncate">
                    {campaignCategories.find((c) => c.id === profileNominee.categoryId)?.name || 'Award Nominee'}
                  </p>
                  <h3 className="font-display text-xl font-extrabold truncate">{profileNominee.name}</h3>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F5F7FA] p-3.5 rounded-2xl">
                <div>
                  <p className="text-[11px] font-semibold text-[#5A6B82]">Confirmed Votes</p>
                  <p className="font-display text-xl font-extrabold text-[#071B3A] tabular-nums">
                    {(profileNominee.voteCount || 0).toLocaleString()}
                  </p>
                </div>
                {profileNominee.location && (
                  <div className="text-right">
                    <p className="text-[11px] font-semibold text-[#5A6B82]">Location</p>
                    <p className="text-xs font-bold text-[#071B3A]">{profileNominee.location}</p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#5A6B82]">Biography</h4>
                <p className="text-xs sm:text-sm text-[#142238] leading-relaxed whitespace-pre-line">
                  {profileNominee.bio || 'Official nominee in the Zedvevo Local Awards.'}
                </p>
              </div>

              {profileNominee.socialLinks && Object.values(profileNominee.socialLinks).some(Boolean) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {Object.entries(profileNominee.socialLinks).map(([platform, link]) =>
                    link ? (
                      <a
                        key={platform}
                        href={link.startsWith('http') ? link : `https://${link}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-bold capitalize inline-flex items-center gap-1"
                      >
                        {platform} <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null
                  )}
                </div>
              )}

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProfileNominee(null)}
                  className="px-4 py-3 rounded-2xl bg-[#F5F7FA] text-[#071B3A] text-xs font-bold"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareNominee(profileNominee)}
                  className="px-4 py-3 rounded-2xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Share2 className="w-4 h-4 text-[#236BCE]" /> Share
                </button>
                <button
                  type="button"
                  disabled={!canVoteNow}
                  onClick={() => {
                    const target = profileNominee;
                    setProfileNominee(null);
                    openVoteModal(target);
                  }}
                  className="flex-1 py-3 rounded-2xl bg-[#071B3A] hover:bg-[#236BCE] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Vote className="w-4 h-4" /> Vote for {profileNominee.name}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Public Voting Modal — No Login Required */}
      {voteNominee && selectedCampaign && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="ios-sheet max-w-md w-full p-6 space-y-5 my-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl overflow-hidden bg-[#071B3A] shrink-0">
                  {voteNominee.photoUrl ? (
                    <SmartImage
                      src={voteNominee.photoUrl}
                      alt={voteNominee.name}
                      fallbackType="avatar"
                      fallbackLabel={voteNominee.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white font-extrabold">
                      {voteNominee.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#236BCE] truncate">
                    {voteNomineeCategory?.name || 'Award Category'}
                  </p>
                  <h3 className="font-display text-lg font-extrabold text-[#071B3A] truncate">
                    Vote for {voteNominee.name}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close voting dialog"
                onClick={() => {
                  if (votePollRef.current) window.clearInterval(votePollRef.current);
                  setVoteNominee(null);
                }}
                className="w-8 h-8 rounded-full bg-[#F5F7FA] text-[#071B3A] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {votePendingRef ? (
              <div className="bg-[#EDF3FC] border border-[#236BCE]/25 rounded-2xl p-5 text-center space-y-3">
                <Loader2 className="w-9 h-9 text-[#236BCE] animate-spin mx-auto" />
                <h4 className="font-display text-base font-extrabold text-[#071B3A]">
                  Waiting for Lipila Mobile Money Confirmation
                </h4>
                <p className="text-xs text-[#142238] leading-relaxed">{voteStatusMsg}</p>
                <p className="text-[11px] font-bold text-[#5A6B82]">
                  Ref: {votePendingRef} · Total: {formatZmw(totalVoteAmountZmw)}
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void checkVoteOnce(votePendingRef, voteNominee, safeVoteQty)}
                    className="px-4 py-2.5 rounded-xl bg-[#071B3A] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Check Status Now
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (votePollRef.current) window.clearInterval(votePollRef.current);
                      setVotePendingRef(null);
                      setVoteSubmitting(false);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-white text-[#5A6B82] text-xs font-bold border border-[#DCE6F2]"
                  >
                    Back
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitVote} className="space-y-4">
                {/* Vote Quantity Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#071B3A]">
                    <span>Select Number of Votes</span>
                    <span className="text-[#236BCE]">
                      {unitVotePriceZmw === 0 ? 'Free Voting' : `${formatZmw(unitVotePriceZmw)} per vote`}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[1, 5, 10, 25].map((qty) => (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => setVoteQuantity(qty)}
                        className={`py-2.5 rounded-xl text-xs font-extrabold border transition-all tabular-nums ${
                          voteQuantity === qty
                            ? 'bg-[#071B3A] text-white border-[#071B3A]'
                            : 'bg-[#F5F7FA] text-[#071B3A] border-[#DCE6F2] hover:bg-[#EAF0F8]'
                        }`}
                      >
                        {qty} {qty === 1 ? 'vote' : 'votes'}
                        {unitVotePriceZmw > 0 && (
                          <span className="block text-[10px] opacity-80 font-semibold">
                            {formatZmw(qty * unitVotePriceZmw)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-[#5A6B82] shrink-0">Custom votes:</label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={voteQuantity}
                      onChange={(e) => setVoteQuantity(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))}
                      className="w-full px-3 py-2 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-bold text-[#071B3A] tabular-nums"
                    />
                  </div>
                </div>

                {/* Live Cost Summary */}
                <div className="rounded-2xl bg-gradient-to-r from-[#071B3A] to-[#102D52] text-white p-4 flex items-center justify-between">
                  <div>
                    <p className="text-[11px] text-blue-200 font-semibold">Total Payable</p>
                    <p className="text-xs text-blue-100 tabular-nums">
                      {safeVoteQty} vote(s) × {unitVotePriceZmw === 0 ? 'Free' : formatZmw(unitVotePriceZmw)}
                    </p>
                  </div>
                  <p className="font-display text-2xl font-extrabold tabular-nums">
                    {totalVoteAmountZmw === 0 ? (isAdmin ? 'FREE (ADMIN)' : 'FREE') : formatZmw(totalVoteAmountZmw)}
                  </p>
                </div>

                {totalVoteAmountZmw > 0 && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#071B3A] block">Mobile Money Network</label>
                      <div className="grid grid-cols-3 gap-2">
                        {MOBILE_NETWORKS.map((net) => (
                          <button
                            key={net.id}
                            type="button"
                            onClick={() => setVoteNetwork(net.id)}
                            className={`p-2 rounded-xl border text-center transition-all ${
                              voteNetwork === net.id
                                ? 'bg-[#EDF3FC] border-[#236BCE] text-[#071B3A]'
                                : 'bg-white border-[#DCE6F2] text-[#5A6B82]'
                            }`}
                          >
                            <span className="block text-xs font-extrabold">{net.label}</span>
                            <span className="block text-[10px]">{net.hint}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#071B3A] block">
                        Zambian Mobile Money Number *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-[#5A6B82] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          value={votePhone}
                          onChange={(e) => setVotePhone(e.target.value)}
                          placeholder="e.g. 0977123456 or +260977123456"
                          className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-semibold text-[#071B3A]"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#071B3A] block">Your Name (Optional)</label>
                  <input
                    type="text"
                    value={voterName}
                    onChange={(e) => setVoterName(e.target.value)}
                    placeholder="Fan or supporter name"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-medium text-[#071B3A]"
                  />
                </div>

                {voteError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-700 flex items-start gap-2">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{voteError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={voteSubmitting}
                  className="w-full py-3.5 rounded-2xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-[#236BCE]/30 disabled:opacity-60"
                >
                  {voteSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Processing...
                    </>
                  ) : totalVoteAmountZmw === 0 ? (
                    <>
                      <Vote className="w-4 h-4" /> {isAdmin ? `Count ${safeVoteQty} Vote(s) Free (Admin)` : 'Submit Free Vote'}
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" /> Pay {formatZmw(totalVoteAmountZmw)} via Lipila &amp; Vote
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Nominee Self-Registration Modal */}
      {showRegisterModal && selectedCampaign && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="ios-sheet max-w-xl w-full p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#236BCE]">
                  {selectedCampaign.title}
                </p>
                <h3 className="font-display text-xl font-extrabold text-[#071B3A]">
                  Register as Award Nominee
                </h3>
                <p className="text-xs text-[#5A6B82] mt-0.5">
                  No Zedvevo login required. Paid entries publish automatically once Lipila verifies payment.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close registration modal"
                onClick={() => {
                  if (regPollRef.current) window.clearInterval(regPollRef.current);
                  setShowRegisterModal(false);
                }}
                className="w-8 h-8 rounded-full bg-[#F5F7FA] text-[#071B3A] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {regPendingRef ? (
              <div className="bg-[#EDF3FC] border border-[#236BCE]/25 rounded-2xl p-6 text-center space-y-3">
                <Loader2 className="w-10 h-10 text-[#236BCE] animate-spin mx-auto" />
                <h4 className="font-display text-base font-extrabold text-[#071B3A]">
                  Confirming Nomination Payment via Lipila
                </h4>
                <p className="text-xs text-[#142238] leading-relaxed">{regStatusMsg}</p>
                <p className="text-[11px] font-bold text-[#5A6B82]">
                  Reference: {regPendingRef} · Fee: {formatZmw(effectiveRegFeeZmw)}
                </p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      void checkRegistrationOnce(regPendingRef, {
                        id: regPendingRef,
                        campaignId: selectedCampaign.id,
                        categoryId: regCategoryId,
                        name: regName.trim() || 'Nominee',
                        bio: regBio.trim(),
                        photoUrl: regPhotoUrl.trim() || undefined,
                        promoImageUrl: regPromoUrl.trim() || undefined,
                        location: regLocation.trim() || 'Zambia',
                        status: 'approved',
                        paymentStatus: 'paid',
                        voteCount: 0,
                        isWinner: false,
                        createdAt: new Date().toISOString(),
                      })
                    }
                    className="px-4 py-2.5 rounded-xl bg-[#071B3A] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Check Payment Status
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (regPollRef.current) window.clearInterval(regPollRef.current);
                      setRegPendingRef(null);
                      setRegSubmitting(false);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-white text-[#5A6B82] text-xs font-bold border border-[#DCE6F2]"
                  >
                    Edit Form
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitRegistration} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#071B3A] block">Full Name / Stage Name *</label>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Chef 187 / Young Star"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-semibold text-[#071B3A]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#071B3A] block">Award Category *</label>
                    <select
                      required
                      value={regCategoryId}
                      onChange={(e) => setRegCategoryId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-semibold text-[#071B3A]"
                    >
                      {campaignCategories.map((cat) => {
                        const fee = getEffectiveNominationFee(
                          selectedCampaign,
                          cat,
                          awardSettings.defaultNominationFeeZmw ?? 20
                        );
                        return (
                          <option key={cat.id} value={cat.id}>
                            {cat.name} ({fee === 0 ? 'Free' : formatZmw(fee)})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#071B3A] block">
                      {isAdmin ? 'Phone Number (Optional for Admin)' : 'Phone Number *'}
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-[#5A6B82] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required={!isAdmin}
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="0977123456"
                        className="w-full pl-8 pr-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-semibold text-[#071B3A]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#071B3A] block">Email Address (Optional)</label>
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-[#5A6B82] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="artist@example.com"
                        className="w-full pl-8 pr-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-medium text-[#071B3A]"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#071B3A] block">City / Location</label>
                    <input
                      type="text"
                      value={regLocation}
                      onChange={(e) => setRegLocation(e.target.value)}
                      placeholder="e.g. Lusaka, Copperbelt, Livingstone"
                      className="w-full px-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-medium text-[#071B3A]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#071B3A] block">Profile Photo</label>
                    <div className="flex items-center gap-2">
                      <label className="flex-1 cursor-pointer px-3 py-2.5 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-bold inline-flex items-center justify-center gap-1.5 border border-[#236BCE]/25">
                        {regUploadingPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        {regPhotoUrl ? 'Change Photo' : 'Upload Photo'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const inputEl = e.currentTarget;
                            const f = e.target.files?.[0];
                            window.setTimeout(() => {
                              try {
                                inputEl.value = '';
                              } catch {
                                // Ignore
                              }
                            }, 0);
                            void handleUploadNomineePhoto(f, 'photo');
                          }}
                        />
                      </label>
                      {regPhotoUrl && (
                        <>
                          <SmartImage
                            src={regPhotoUrl}
                            alt="Profile Photo Preview"
                            fallbackType="avatar"
                            className="w-9 h-9 rounded-xl object-cover ring-1 ring-[#DCE6F2]"
                          />
                          <button
                            type="button"
                            onClick={() => setRegPhotoUrl('')}
                            className="px-2 py-1.5 rounded-lg bg-[#F5F7FA] hover:bg-rose-50 text-[#475569] hover:text-rose-700 text-[11px] font-bold border border-[#DCE6F2]"
                            title="Remove uploaded photo"
                          >
                            Remove
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#071B3A] block">Biography *</label>
                  <textarea
                    required
                    rows={3}
                    value={regBio}
                    onChange={(e) => setRegBio(e.target.value)}
                    placeholder="Share your artistic journey, achievements, and why supporters should vote for you..."
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-xs font-medium text-[#071B3A]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#071B3A] block">Promotional Poster Photo (Optional)</label>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 cursor-pointer px-3 py-2 rounded-xl bg-[#F5F7FA] hover:bg-[#EDF3FC] border border-[#DCE6F2] text-xs font-semibold text-[#071B3A] inline-flex items-center justify-center gap-1.5">
                      {regUploadingPromo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      {regPromoUrl ? 'Change Poster Photo' : 'Upload Promo Photo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const inputEl = e.currentTarget;
                          const f = e.target.files?.[0];
                          window.setTimeout(() => {
                            try {
                              inputEl.value = '';
                            } catch {
                              // Ignore
                            }
                          }, 0);
                          void handleUploadNomineePhoto(f, 'promo');
                        }}
                      />
                    </label>
                    {regPromoUrl && (
                      <>
                        <SmartImage
                          src={regPromoUrl}
                          alt="Promo Poster Preview"
                          fallbackType="banner"
                          className="w-9 h-9 rounded-xl object-cover ring-1 ring-[#DCE6F2]"
                        />
                        <button
                          type="button"
                          onClick={() => setRegPromoUrl('')}
                          className="px-2 py-1.5 rounded-lg bg-[#F5F7FA] hover:bg-rose-50 text-[#475569] hover:text-rose-700 text-[11px] font-bold border border-[#DCE6F2]"
                          title="Remove promo poster"
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={regInstagram}
                    onChange={(e) => setRegInstagram(e.target.value)}
                    placeholder="Instagram URL"
                    className="px-2.5 py-2 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-[11px] font-medium"
                  />
                  <input
                    type="text"
                    value={regFacebook}
                    onChange={(e) => setRegFacebook(e.target.value)}
                    placeholder="Facebook URL"
                    className="px-2.5 py-2 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-[11px] font-medium"
                  />
                  <input
                    type="text"
                    value={regTiktok}
                    onChange={(e) => setRegTiktok(e.target.value)}
                    placeholder="TikTok URL"
                    className="px-2.5 py-2 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-[11px] font-medium"
                  />
                  <input
                    type="text"
                    value={regYoutube}
                    onChange={(e) => setRegYoutube(e.target.value)}
                    placeholder="YouTube URL"
                    className="px-2.5 py-2 rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] text-[11px] font-medium"
                  />
                </div>

                {/* Registration Fee & Lipila Network */}
                <div className="rounded-2xl bg-gradient-to-r from-[#071B3A] to-[#102D52] text-white p-4 flex items-center justify-between">
                  <div>
                    <p className="text-[11px] text-blue-200 font-semibold">Nomination Registration Fee</p>
                    <p className="text-xs text-blue-100">{regCategory?.name || 'Selected Category'}</p>
                  </div>
                  <p className="font-display text-2xl font-extrabold tabular-nums">
                    {effectiveRegFeeZmw === 0 ? (isAdmin ? 'FREE (ADMIN)' : 'FREE') : formatZmw(effectiveRegFeeZmw)}
                  </p>
                </div>

                {effectiveRegFeeZmw > 0 && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-[#071B3A] block">Lipila Mobile Money Wallet</label>
                    <div className="grid grid-cols-3 gap-2">
                      {MOBILE_NETWORKS.map((net) => (
                        <button
                          key={net.id}
                          type="button"
                          onClick={() => setRegNetwork(net.id)}
                          className={`p-2 rounded-xl border text-center transition-all ${
                            regNetwork === net.id
                              ? 'bg-[#EDF3FC] border-[#236BCE] text-[#071B3A]'
                              : 'bg-white border-[#DCE6F2] text-[#5A6B82]'
                          }`}
                        >
                          <span className="block text-xs font-extrabold">{net.label}</span>
                          <span className="block text-[10px]">{net.hint}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {regError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-700 flex items-start gap-2">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{regError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={regSubmitting || regUploadingPhoto || regUploadingPromo}
                  className="w-full py-3.5 rounded-2xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-[#236BCE]/30 disabled:opacity-60"
                >
                  {regSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Submitting...
                    </>
                  ) : effectiveRegFeeZmw === 0 ? (
                    <>
                      <Sparkles className="w-4 h-4" />{' '}
                      {isAdmin ? 'Add Nominee to Category Free (Admin)' : 'Submit & Publish Free Nomination'}
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" /> Pay {formatZmw(effectiveRegFeeZmw)} via Lipila &amp; Register
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Official Verified Payment & Vote Receipt Modal */}
      {activeReceipt && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="ios-sheet max-w-md w-full overflow-hidden my-auto">
            <div className="bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#236BCE] text-white p-6 text-center space-y-2 relative">
              <button
                type="button"
                aria-label="Close receipt"
                onClick={() => setActiveReceipt(null)}
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="w-12 h-12 rounded-2xl bg-emerald-400/20 border border-emerald-300/40 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7 text-emerald-300" />
              </div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#8FB8FF]">
                Verified Payment Receipt
              </p>
              <h3 className="font-display text-xl font-extrabold">
                {activeReceipt.kind === 'nomination'
                  ? 'Nominee Published!'
                  : `${activeReceipt.voteQuantity || 1} Vote(s) Recorded!`}
              </h3>
              <p className="text-xs text-blue-100">Ref: {activeReceipt.paymentReference}</p>
            </div>

            <div className="p-6 space-y-4">
              <div className="divide-y divide-[#E8EEF6] text-xs">
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5A6B82] font-semibold">Campaign</span>
                  <span className="text-[#071B3A] font-bold text-right">{activeReceipt.campaignTitle}</span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5A6B82] font-semibold">Category</span>
                  <span className="text-[#071B3A] font-bold text-right">{activeReceipt.categoryName}</span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5A6B82] font-semibold">Nominee</span>
                  <span className="text-[#071B3A] font-bold text-right">{activeReceipt.nomineeName}</span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5A6B82] font-semibold">Amount Paid</span>
                  <span className="text-[#236BCE] font-extrabold tabular-nums">
                    {formatZmw(activeReceipt.amount)} {activeReceipt.currency || 'ZMW'}
                  </span>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5A6B82] font-semibold">Method</span>
                  <span className="text-[#071B3A] font-bold">{activeReceipt.paymentMethod}</span>
                </div>
                {activeReceipt.providerTransactionId && (
                  <div className="py-2 flex justify-between gap-2">
                    <span className="text-[#5A6B82] font-semibold">Gateway Ref</span>
                    <span className="text-[#071B3A] font-mono text-[11px]">{activeReceipt.providerTransactionId}</span>
                  </div>
                )}
                <div className="py-2 flex justify-between gap-2">
                  <span className="text-[#5A6B82] font-semibold">Verified At</span>
                  <span className="text-[#071B3A] font-semibold">{formatReceiptDate(activeReceipt.verifiedAt)}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => downloadReceiptPng(activeReceipt)}
                  className="flex-1 py-3 px-4 rounded-2xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4" /> Download PNG
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareReceipt(activeReceipt)}
                  className="flex-1 py-3 px-4 rounded-2xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  {copiedReceipt ? <Check className="w-4 h-4 text-emerald-600" /> : <Share2 className="w-4 h-4" />}
                  {copiedReceipt ? 'Link Copied' : 'Share Receipt'}
                </button>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(activeReceipt.paymentReference);
                    setCopiedReceipt(true);
                    setTimeout(() => setCopiedReceipt(false), 2000);
                  } catch {
                    // Ignore
                  }
                }}
                className="w-full py-2 text-[11px] font-bold text-[#5A6B82] hover:text-[#071B3A] inline-flex items-center justify-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy Reference ({activeReceipt.paymentReference})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
