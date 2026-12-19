import fs from 'fs';
import path from 'path';

export interface LedgerNominee {
  id: string;
  campaignId: string;
  categoryId: string;
  name: string;
  bio: string;
  photoUrl: string;
  promoImageUrl: string;
  location: string;
  phoneNumber: string;
  email: string;
  socialLinks: Record<string, string>;
  status: 'approved';
  paymentStatus: 'free' | 'paid';
  registrationReference: string;
  amountPaidZmw: number;
  voteCount: number;
  isWinner: boolean;
  submittedByUid: string;
  createdAt: string;
  updatedAt: string;
  syncedToFirestore?: boolean;
}

export interface LedgerRegistration {
  id: string;
  paymentReference: string;
  providerTransactionId: string;
  nomineeId: string;
  campaignId: string;
  campaignTitle: string;
  categoryId: string;
  categoryName: string;
  fullName: string;
  phoneNumber: string;
  email: string;
  bio: string;
  photoUrl: string;
  promoImageUrl: string;
  location: string;
  socialLinks: Record<string, string>;
  amount: number;
  currency: string;
  paymentMethod: string;
  status: string;
  paymentStatus: string;
  fulfilled: boolean;
  statusMessage: string;
  submittedByUid: string;
  verifiedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerTransaction {
  id: string;
  paymentReference: string;
  providerTransactionId: string;
  kind: 'nomination' | 'vote';
  campaignId: string;
  campaignTitle: string;
  categoryId: string;
  categoryName: string;
  nomineeId: string;
  nomineeName: string;
  voteQuantity?: number;
  unitPriceZmw?: number;
  amount: number;
  currency: string;
  paymentMethod: string;
  phoneNumber: string;
  voterName?: string;
  status: string;
  fulfilled: boolean;
  statusMessage: string;
  verifiedAt: string;
  createdAt: string;
  updatedAt: string;
  syncedToFirestore?: boolean;
}

export interface LedgerVote {
  id: string;
  paymentReference: string;
  providerTransactionId: string;
  campaignId: string;
  campaignTitle: string;
  categoryId: string;
  categoryName: string;
  nomineeId: string;
  nomineeName: string;
  voteQuantity: number;
  unitPriceZmw: number;
  amountPaidZmw: number;
  currency: string;
  paymentMethod: string;
  maskedPhone: string;
  voterName?: string;
  status: 'confirmed';
  verifiedAt: string;
  createdAt: string;
  syncedToFirestore?: boolean;
}

interface AwardsRuntimeLedger {
  version: number;
  nominees: Record<string, LedgerNominee>;
  registrations: Record<string, LedgerRegistration>;
  transactions: Record<string, LedgerTransaction>;
  votes: Record<string, LedgerVote>;
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LEDGER_FILE = path.join(DATA_DIR, 'awards_runtime_ledger.json');

let memoryLedger: AwardsRuntimeLedger | null = null;

function createEmptyLedger(): AwardsRuntimeLedger {
  return {
    version: 1,
    nominees: {},
    registrations: {},
    transactions: {},
    votes: {},
    updatedAt: new Date().toISOString(),
  };
}

function readLedger(): AwardsRuntimeLedger {
  if (memoryLedger) return memoryLedger;
  try {
    if (fs.existsSync(LEDGER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8')) as Partial<AwardsRuntimeLedger>;
      memoryLedger = {
        version: 1,
        nominees: parsed.nominees && typeof parsed.nominees === 'object' ? parsed.nominees : {},
        registrations: parsed.registrations && typeof parsed.registrations === 'object' ? parsed.registrations : {},
        transactions: parsed.transactions && typeof parsed.transactions === 'object' ? parsed.transactions : {},
        votes: parsed.votes && typeof parsed.votes === 'object' ? parsed.votes : {},
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
      return memoryLedger;
    }
  } catch {
    // Fall back to empty ledger if file is corrupt/unreadable
  }
  memoryLedger = createEmptyLedger();
  return memoryLedger;
}

function writeLedger(ledger: AwardsRuntimeLedger): void {
  ledger.updatedAt = new Date().toISOString();
  memoryLedger = ledger;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const tmp = `${LEDGER_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, LEDGER_FILE);
  } catch (err) {
    console.warn('[awards-ledger] Failed to persist runtime ledger to disk:', err instanceof Error ? err.message : err);
  }
}

export function stripPrivateNomineeFields(nom: LedgerNominee): Record<string, unknown> {
  return {
    id: nom.id,
    campaignId: nom.campaignId,
    categoryId: nom.categoryId,
    name: nom.name,
    bio: nom.bio,
    photoUrl: nom.photoUrl,
    promoImageUrl: nom.promoImageUrl,
    location: nom.location,
    socialLinks: nom.socialLinks || {},
    status: nom.status,
    paymentStatus: nom.paymentStatus,
    registrationReference: nom.registrationReference,
    amountPaidZmw: nom.amountPaidZmw,
    voteCount: nom.voteCount,
    isWinner: nom.isWinner,
    createdAt: nom.createdAt,
    updatedAt: nom.updatedAt,
    source: 'server_ledger',
  };
}

export function getPublicLedgerNominees(): Array<Record<string, unknown>> {
  const ledger = readLedger();
  return Object.values(ledger.nominees)
    .filter((n) => n.status === 'approved' && !n.syncedToFirestore)
    .map(stripPrivateNomineeFields);
}

export function getLedgerNomineeById(nomineeId: string): Record<string, unknown> | null {
  const ledger = readLedger();
  const nom = ledger.nominees[nomineeId];
  if (!nom || nom.status !== 'approved') return null;
  return stripPrivateNomineeFields(nom);
}

export function getLedgerUnsyncedVoteCredits(): {
  byNominee: Record<string, number>;
  byCategory: Record<string, number>;
  byCampaign: Record<string, number>;
} {
  const ledger = readLedger();
  const byNominee: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  const byCampaign: Record<string, number> = {};
  for (const vote of Object.values(ledger.votes)) {
    if (vote.syncedToFirestore) continue;
    const qty = Math.max(0, Math.round(Number(vote.voteQuantity) || 0));
    if (qty <= 0) continue;
    // Votes for ledger-only nominees are already reflected on their LedgerNominee.voteCount
    const isLedgerOnlyNominee = Boolean(ledger.nominees[vote.nomineeId] && !ledger.nominees[vote.nomineeId].syncedToFirestore);
    if (!isLedgerOnlyNominee) {
      byNominee[vote.nomineeId] = (byNominee[vote.nomineeId] || 0) + qty;
    }
    byCategory[vote.categoryId] = (byCategory[vote.categoryId] || 0) + qty;
    byCampaign[vote.campaignId] = (byCampaign[vote.campaignId] || 0) + qty;
  }
  return { byNominee, byCategory, byCampaign };
}

export function getLedgerUnsyncedNomineeCounts(): {
  byCategory: Record<string, number>;
  byCampaign: Record<string, number>;
} {
  const ledger = readLedger();
  const byCategory: Record<string, number> = {};
  const byCampaign: Record<string, number> = {};
  for (const nom of Object.values(ledger.nominees)) {
    if (nom.status !== 'approved' || nom.syncedToFirestore) continue;
    byCategory[nom.categoryId] = (byCategory[nom.categoryId] || 0) + 1;
    byCampaign[nom.campaignId] = (byCampaign[nom.campaignId] || 0) + 1;
  }
  return { byCategory, byCampaign };
}

export function recordPendingNominationInLedger(reg: LedgerRegistration, tx: LedgerTransaction): void {
  const ledger = readLedger();
  ledger.registrations[reg.paymentReference] = reg;
  ledger.transactions[tx.paymentReference] = tx;
  writeLedger(ledger);
}

export function recordInstantFreeNominationInLedger(params: {
  nominee: LedgerNominee;
  registration: LedgerRegistration;
  transaction: LedgerTransaction;
}): void {
  const ledger = readLedger();
  ledger.nominees[params.nominee.id] = params.nominee;
  ledger.registrations[params.registration.paymentReference] = params.registration;
  ledger.transactions[params.transaction.paymentReference] = params.transaction;
  writeLedger(ledger);
}

export function getLedgerRegistration(referenceId: string): LedgerRegistration | null {
  const ledger = readLedger();
  return ledger.registrations[referenceId] || null;
}

export function updateLedgerRegistrationStatus(
  referenceId: string,
  status: string,
  providerTransactionId: string,
  message: string
): void {
  const ledger = readLedger();
  const nowIso = new Date().toISOString();
  const reg = ledger.registrations[referenceId];
  if (reg) {
    reg.paymentStatus = status;
    reg.providerTransactionId = providerTransactionId || reg.providerTransactionId;
    reg.statusMessage = message;
    reg.updatedAt = nowIso;
  }
  const tx = ledger.transactions[referenceId];
  if (tx) {
    tx.status = status;
    tx.providerTransactionId = providerTransactionId || tx.providerTransactionId;
    tx.statusMessage = message;
    tx.updatedAt = nowIso;
  }
  writeLedger(ledger);
}

export function fulfillNominationInLedger(
  referenceId: string,
  providerTransactionId: string,
  nowIso: string
): { nomineeId: string; alreadyFulfilled: boolean } | null {
  const ledger = readLedger();
  const reg = ledger.registrations[referenceId];
  if (!reg) return null;
  if (reg.fulfilled && reg.status === 'approved') {
    return { nomineeId: reg.nomineeId, alreadyFulfilled: true };
  }
  const nomineeId = reg.nomineeId;
  ledger.nominees[nomineeId] = {
    id: nomineeId,
    campaignId: reg.campaignId,
    categoryId: reg.categoryId,
    name: reg.fullName,
    bio: reg.bio,
    photoUrl: reg.photoUrl,
    promoImageUrl: reg.promoImageUrl,
    location: reg.location,
    phoneNumber: reg.phoneNumber,
    email: reg.email,
    socialLinks: reg.socialLinks || {},
    status: 'approved',
    paymentStatus: 'paid',
    registrationReference: referenceId,
    amountPaidZmw: reg.amount,
    voteCount: ledger.nominees[nomineeId]?.voteCount || 0,
    isWinner: false,
    submittedByUid: reg.submittedByUid || '',
    createdAt: ledger.nominees[nomineeId]?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  reg.status = 'approved';
  reg.paymentStatus = 'paid';
  reg.fulfilled = true;
  reg.providerTransactionId = providerTransactionId;
  reg.verifiedAt = nowIso;
  reg.statusMessage = 'Payment verified and nominee automatically approved.';
  reg.updatedAt = nowIso;

  const tx = ledger.transactions[referenceId];
  if (tx) {
    tx.status = 'paid';
    tx.fulfilled = true;
    tx.nomineeId = nomineeId;
    tx.providerTransactionId = providerTransactionId;
    tx.verifiedAt = nowIso;
    tx.statusMessage = 'Nomination fee verified & published.';
    tx.updatedAt = nowIso;
  }
  writeLedger(ledger);
  return { nomineeId, alreadyFulfilled: false };
}

export function recordPendingVoteInLedger(tx: LedgerTransaction): void {
  const ledger = readLedger();
  ledger.transactions[tx.paymentReference] = tx;
  writeLedger(ledger);
}

export function recordInstantFreeVoteInLedger(vote: LedgerVote, tx: LedgerTransaction): void {
  const ledger = readLedger();
  ledger.votes[vote.paymentReference] = vote;
  ledger.transactions[tx.paymentReference] = tx;
  const nom = ledger.nominees[vote.nomineeId];
  if (nom) {
    nom.voteCount = Math.max(0, Number(nom.voteCount || 0) + vote.voteQuantity);
    nom.updatedAt = vote.verifiedAt;
  }
  writeLedger(ledger);
}

export function getLedgerTransaction(referenceId: string): LedgerTransaction | null {
  const ledger = readLedger();
  return ledger.transactions[referenceId] || null;
}

export function updateLedgerTransactionStatus(
  referenceId: string,
  status: string,
  providerTransactionId: string,
  message: string
): void {
  const ledger = readLedger();
  const tx = ledger.transactions[referenceId];
  if (!tx) return;
  tx.status = status;
  tx.providerTransactionId = providerTransactionId || tx.providerTransactionId;
  tx.statusMessage = message;
  tx.updatedAt = new Date().toISOString();
  writeLedger(ledger);
}

export function fulfillVoteInLedger(
  referenceId: string,
  providerTransactionId: string,
  maskedPhone: string,
  nowIso: string
): { voteQuantity: number; alreadyFulfilled: boolean } | null {
  const ledger = readLedger();
  const tx = ledger.transactions[referenceId];
  if (!tx || tx.kind !== 'vote') return null;
  const voteQuantity = Math.max(1, Math.round(Number(tx.voteQuantity || 1)));
  if (tx.fulfilled && tx.status === 'paid') {
    return { voteQuantity, alreadyFulfilled: true };
  }
  ledger.votes[referenceId] = {
    id: referenceId,
    paymentReference: referenceId,
    providerTransactionId,
    campaignId: tx.campaignId,
    campaignTitle: tx.campaignTitle,
    categoryId: tx.categoryId,
    categoryName: tx.categoryName,
    nomineeId: tx.nomineeId,
    nomineeName: tx.nomineeName,
    voteQuantity,
    unitPriceZmw: Number(tx.unitPriceZmw || 0),
    amountPaidZmw: tx.amount,
    currency: tx.currency || 'ZMW',
    paymentMethod: tx.paymentMethod,
    maskedPhone,
    voterName: tx.voterName,
    status: 'confirmed',
    verifiedAt: nowIso,
    createdAt: nowIso,
  };
  tx.status = 'paid';
  tx.fulfilled = true;
  tx.providerTransactionId = providerTransactionId;
  tx.verifiedAt = nowIso;
  tx.statusMessage = `${voteQuantity} votes confirmed and recorded.`;
  tx.updatedAt = nowIso;

  const nom = ledger.nominees[tx.nomineeId];
  if (nom) {
    nom.voteCount = Math.max(0, Number(nom.voteCount || 0) + voteQuantity);
    nom.updatedAt = nowIso;
  }
  writeLedger(ledger);
  return { voteQuantity, alreadyFulfilled: false };
}

export function getLedgerSyncPendingItems(): {
  nominees: LedgerNominee[];
  votes: LedgerVote[];
} {
  const ledger = readLedger();
  return {
    nominees: Object.values(ledger.nominees).filter((n) => n.status === 'approved' && !n.syncedToFirestore),
    votes: Object.values(ledger.votes).filter((v) => v.status === 'confirmed' && !v.syncedToFirestore),
  };
}

export function markLedgerNomineeSynced(nomineeId: string): void {
  const ledger = readLedger();
  if (ledger.nominees[nomineeId]) {
    ledger.nominees[nomineeId].syncedToFirestore = true;
    writeLedger(ledger);
  }
}

export function markLedgerVoteSynced(paymentReference: string): void {
  const ledger = readLedger();
  if (ledger.votes[paymentReference]) {
    ledger.votes[paymentReference].syncedToFirestore = true;
    writeLedger(ledger);
  }
}

export function getAdminLedgerSnapshot(): {
  nominees: Array<Record<string, unknown>>;
  registrations: LedgerRegistration[];
  transactions: LedgerTransaction[];
  votes: LedgerVote[];
  pendingNomineesCount: number;
  pendingVotesCount: number;
} {
  const ledger = readLedger();
  const pendingNominees = Object.values(ledger.nominees).filter((n) => !n.syncedToFirestore);
  const pendingVotes = Object.values(ledger.votes).filter((v) => !v.syncedToFirestore);
  return {
    nominees: pendingNominees.map(stripPrivateNomineeFields),
    registrations: Object.values(ledger.registrations),
    transactions: Object.values(ledger.transactions),
    votes: Object.values(ledger.votes),
    pendingNomineesCount: pendingNominees.filter((n) => n.status === 'approved').length,
    pendingVotesCount: pendingVotes.filter((v) => v.status === 'confirmed').length,
  };
}

export function incrementLedgerNomineeVoteIfPresent(
  nomineeId: string,
  voteQuantity: number,
  nowIso: string
): boolean {
  const ledger = readLedger();
  const nom = ledger.nominees[nomineeId];
  if (!nom || nom.syncedToFirestore) return false;
  nom.voteCount = Math.max(0, Number(nom.voteCount || 0) + Math.max(1, Math.round(voteQuantity)));
  nom.updatedAt = nowIso;
  writeLedger(ledger);
  return true;
}

export function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  const msg = String((err as { message?: unknown }).message || '');
  return (
    code === 7 ||
    code === 'permission-denied' ||
    code === 'PERMISSION_DENIED' ||
    /PERMISSION_DENIED|Missing or insufficient permissions/i.test(msg)
  );
}
