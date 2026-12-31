import { auth } from '../lib/supabaseAuthCompat';
import { getSupabaseAccessToken } from '../lib/supabase';
import type { ArtistMembershipRecord, ArtworkClaimRequest, MobileMoneyNetwork } from '../types';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  const sbToken = await getSupabaseAccessToken().catch(() => null);
  return {
    Authorization: `Bearer ${token}`,
    ...(sbToken ? { 'X-Supabase-Access-Token': sbToken } : {}),
  };
}

export interface MyMembershipResponse {
  active: boolean;
  membership: ArtistMembershipRecord | null;
  freeArtworksRemaining: number;
}

export async function fetchMyMembershipApi(): Promise<MyMembershipResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/membership/me', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as MyMembershipResponse & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to load membership status.');
  return data;
}

export async function initiateMembershipPaymentApi(params: {
  phoneNumber: string;
  method: MobileMoneyNetwork;
  displayName?: string;
}): Promise<{
  configured?: boolean;
  status: string;
  amount?: number;
  currency?: string;
  paymentReference?: string;
  providerTransactionId?: string;
  merchantInstructions?: string;
  message?: string;
  error?: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/lipila/initiate-membership', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || data.message || 'Failed to initiate membership payment.'));
  }
  return data as {
    configured?: boolean;
    status: string;
    amount?: number;
    currency?: string;
    paymentReference?: string;
    providerTransactionId?: string;
    merchantInstructions?: string;
    message?: string;
  };
}

export async function pollMembershipPaymentStatusApi(referenceId: string): Promise<{
  status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
  verified: boolean;
  amount?: number;
  membership?: ArtistMembershipRecord | null;
  failureReason?: string;
  message?: string;
  gatewayLookupFailed?: boolean;
  gatewayHttpStatus?: number;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/payments/lipila/membership/status/${encodeURIComponent(referenceId)}`, {
    headers,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || 'Unable to verify membership payment status.'));
  }
  return data as {
    status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
    verified: boolean;
    amount?: number;
    membership?: ArtistMembershipRecord | null;
    failureReason?: string;
    message?: string;
    gatewayLookupFailed?: boolean;
    gatewayHttpStatus?: number;
  };
}

export async function claimFreeArtworkApi(params: {
  title: string;
  projectType: 'single' | 'ep' | 'album' | 'video' | 'promo';
  description: string;
}): Promise<{
  ok: boolean;
  membership: ArtistMembershipRecord;
  request: ArtworkClaimRequest;
  freeArtworksRemaining: number;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/membership/claim-artwork', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    membership?: ArtistMembershipRecord;
    request?: ArtworkClaimRequest;
    freeArtworksRemaining?: number;
    error?: string;
  };
  if (!res.ok || !data.membership || !data.request) {
    throw new Error(data.error || 'Could not claim free artwork.');
  }
  return {
    ok: true,
    membership: data.membership,
    request: data.request,
    freeArtworksRemaining: data.freeArtworksRemaining ?? 0,
  };
}

export async function fetchAllMembershipsAdminApi(): Promise<ArtistMembershipRecord[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/memberships', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as { memberships?: ArtistMembershipRecord[]; error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to load artist memberships.');
  return Array.isArray(data.memberships) ? data.memberships : [];
}

export async function adminUpdateMembershipApi(
  uid: string,
  patch: {
    status?: 'active' | 'expired' | 'revoked';
    email?: string;
    displayName?: string;
    extendDays?: number;
    freeUploadsEnabled?: boolean;
    freePromotionEnabled?: boolean;
    freeArtworksTotal?: number;
    freeArtworksUsed?: number;
    artworkRequestId?: string;
    artworkStatus?: 'pending' | 'in_progress' | 'completed';
  }
): Promise<ArtistMembershipRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/memberships/${encodeURIComponent(uid)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; membership?: ArtistMembershipRecord; error?: string };
  if (!res.ok || !data.membership) throw new Error(data.error || 'Failed to update artist membership.');
  return data.membership;
}
