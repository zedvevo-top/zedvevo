import { auth } from '../lib/supabaseAuthCompat';
import { getSupabaseAccessToken } from '../lib/supabase';
import type {
  MobileMoneyNetwork,
  RouteNoteAccessRecord,
  RouteNoteAdminOverview,
  RouteNotePaymentStatus,
  RouteNoteStatusResponse,
} from '../types';

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  let user = auth.currentUser;
  if (!user) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    user = auth.currentUser;
  }
  if (!user) {
    throw new Error('Please sign in with your Zedvevo artist account first.');
  }
  const token = await user.getIdToken();
  const sbToken = await getSupabaseAccessToken().catch(() => null);
  return {
    Authorization: `Bearer ${token}`,
    ...(sbToken ? { 'X-Supabase-Access-Token': sbToken } : {}),
  };
}

export async function fetchMyRouteNoteStatusApi(): Promise<RouteNoteStatusResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/routenote/status', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as RouteNoteStatusResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to verify Distribution access status.');
  }
  return data;
}

export async function initiateRouteNotePaymentApi(params: {
  paymentMode: 'mobile_money' | 'card';
  method?: MobileMoneyNetwork;
  phoneNumber?: string;
  countryCode?: string;
  countryName?: string;
  customerName?: string;
  customerEmail?: string;
  city?: string;
}): Promise<{
  configured?: boolean;
  alreadyUnlocked?: boolean;
  adminBypass?: boolean;
  freeUnlock?: boolean;
  entitlement?: RouteNoteAccessRecord | null;
  status: string;
  amount: number;
  currency: string;
  paymentReference?: string;
  providerTransactionId?: string;
  checkoutUrl?: string;
  merchantInstructions?: string;
  message?: string;
  error?: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/lipila/initiate-routenote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 409 && data.alreadyUnlocked) {
      return {
        alreadyUnlocked: true,
        adminBypass: Boolean(data.adminBypass),
        entitlement: (data.entitlement as RouteNoteAccessRecord) || null,
        status: 'paid',
        amount: Number(data.amount ?? 0),
        currency: String(data.currency || 'ZMW'),
        message: String(data.message || 'Your permanent Music Distribution access is already active.'),
      };
    }
    throw new Error(String(data.error || data.message || 'Could not start Music Distribution Lipila payment.'));
  }
  return {
    configured: Boolean(data.configured ?? true),
    alreadyUnlocked: Boolean(data.alreadyUnlocked),
    adminBypass: Boolean(data.adminBypass),
    freeUnlock: Boolean(data.freeUnlock),
    entitlement: (data.entitlement as RouteNoteAccessRecord | null) || null,
    status: String(data.status || 'pending'),
    amount: Number(data.amount ?? 0),
    currency: String(data.currency || 'ZMW'),
    paymentReference: data.paymentReference ? String(data.paymentReference) : undefined,
    providerTransactionId: data.providerTransactionId ? String(data.providerTransactionId) : undefined,
    checkoutUrl: data.checkoutUrl ? String(data.checkoutUrl) : undefined,
    merchantInstructions: data.merchantInstructions ? String(data.merchantInstructions) : undefined,
    message: data.message ? String(data.message) : undefined,
  };
}

export async function pollRouteNotePaymentStatusApi(
  referenceId: string,
  recheck = false
): Promise<{
  status: RouteNotePaymentStatus;
  verified: boolean;
  amount?: number;
  currency?: string;
  paymentReference: string;
  entitlement?: RouteNoteAccessRecord | null;
  failureReason?: string;
  message?: string;
  gatewayLookupFailed?: boolean;
  gatewayHttpStatus?: number;
}> {
  const headers = await getAuthHeaders();
  const qs = recheck ? '?recheck=1' : '';
  const res = await fetch(`/api/payments/lipila/routenote/status/${encodeURIComponent(referenceId)}${qs}`, {
    headers,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || 'Unable to verify Distribution payment status.'));
  }
  return {
    status: (String(data.status || 'pending') as RouteNotePaymentStatus),
    verified: Boolean(data.verified),
    amount: data.amount !== undefined ? Number(data.amount) : undefined,
    currency: data.currency ? String(data.currency) : undefined,
    paymentReference: String(data.paymentReference || referenceId),
    entitlement: (data.entitlement as RouteNoteAccessRecord | null) || null,
    failureReason: data.failureReason ? String(data.failureReason) : undefined,
    message: data.message ? String(data.message) : undefined,
    gatewayLookupFailed: Boolean(data.gatewayLookupFailed),
    gatewayHttpStatus: data.gatewayHttpStatus !== undefined ? Number(data.gatewayHttpStatus) : undefined,
  };
}

export async function fetchAdminRouteNoteOverviewApi(): Promise<RouteNoteAdminOverview> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/routenote', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as RouteNoteAdminOverview & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load Music Distribution admin records.');
  }
  return data;
}

export async function adminUpdateRouteNoteAccessApi(params: {
  userId: string;
  artistId?: string;
  userEmail?: string;
  displayName?: string;
  action: 'grant' | 'revoke';
  reason: string;
}): Promise<RouteNoteAccessRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/routenote/${encodeURIComponent(params.userId)}/access`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    entitlement?: RouteNoteAccessRecord;
    error?: string;
  };
  if (!res.ok || !data.entitlement) {
    throw new Error(data.error || 'Could not update Distribution access.');
  }
  return data.entitlement;
}

export type DistributionReleaseStatus = 'draft' | 'submitted' | 'in_review' | 'live' | 'needs_changes';

export interface DistributionReleaseRecord {
  id: string;
  userId: string;
  artistName: string;
  userEmail: string;
  title: string;
  releaseType: 'Single' | 'EP' | 'Album';
  featuredArtists?: string;
  genre: string;
  subGenre?: string;
  language: string;
  releaseDate: string;
  recordLabel?: string;
  copyrightLine: string;
  upc?: string;
  isrc?: string;
  explicit: boolean;
  coverArtUrl?: string;
  trackIds: string[];
  trackTitles: string[];
  stores: string[];
  status: DistributionReleaseStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export async function fetchMyDistributionReleasesApi(): Promise<DistributionReleaseRecord[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/distribution/releases', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as { releases?: DistributionReleaseRecord[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load your distribution releases.');
  }
  return data.releases || [];
}

export async function saveDistributionReleaseApi(
  release: Partial<DistributionReleaseRecord>
): Promise<DistributionReleaseRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/distribution/releases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(release),
  });
  const data = (await res.json().catch(() => ({}))) as { release?: DistributionReleaseRecord; error?: string };
  if (!res.ok || !data.release) {
    throw new Error(data.error || 'Could not save release package.');
  }
  return data.release;
}

export async function deleteDistributionReleaseApi(id: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/distribution/releases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not delete release package.');
  }
}

export async function fetchAdminDistributionReleasesApi(): Promise<DistributionReleaseRecord[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/distribution/releases', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as { releases?: DistributionReleaseRecord[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load submitted distribution releases.');
  }
  return data.releases || [];
}

export async function adminUpdateDistributionReleaseApi(
  id: string,
  payload: { status?: DistributionReleaseStatus; adminNote?: string; upc?: string; isrc?: string }
): Promise<DistributionReleaseRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/distribution/releases/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { release?: DistributionReleaseRecord; error?: string };
  if (!res.ok || !data.release) {
    throw new Error(data.error || 'Could not update release status.');
  }
  return data.release;
}

