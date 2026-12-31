import { auth } from '../lib/supabaseAuthCompat';
import { getSupabaseAccessToken } from '../lib/supabase';
import type { MobileMoneyNetwork } from '../types';

export type AlbumReleaseType = 'EP' | 'Full Album';

export interface AlbumTrackInput {
  id: string;
  trackNumber: number;
  title: string;
  audioUrl: string;
  duration?: string;
  durationSec?: number;
  featuredArtists?: string;
  producerCredits?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  const sbToken = await getSupabaseAccessToken().catch(() => null);
  return {
    Authorization: `Bearer ${token}`,
    ...(sbToken ? { 'X-Supabase-Access-Token': sbToken } : {}),
  };
}

export async function fetchMyAlbumsStudioApi() {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/albums/my', { headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not load your albums.');
  return data as {
    albumFeeZmw: number;
    isAdminFree: boolean;
    albums: Array<Record<string, unknown>>;
    transactions: Array<Record<string, unknown>>;
  };
}

export async function adminPublishAlbumFreeApi(payload: {
  title: string;
  coverUrl: string;
  description: string;
  genre: string;
  releaseDate: string;
  albumType: AlbumReleaseType;
  artistName: string;
  featuredArtists?: string;
  producerCredits?: string;
  tracks: AlbumTrackInput[];
}) {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/albums/admin-publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not publish album.');
  return data;
}

export async function initiateAlbumPaymentApi(payload: {
  title: string;
  coverUrl: string;
  description: string;
  genre: string;
  releaseDate: string;
  albumType: AlbumReleaseType;
  artistName: string;
  featuredArtists?: string;
  producerCredits?: string;
  tracks: AlbumTrackInput[];
  paymentMode: 'mobile_money' | 'card';
  method?: MobileMoneyNetwork;
  phoneNumber?: string;
  customerEmail?: string;
  customerName?: string;
  countryCode?: string;
  countryName?: string;
  city?: string;
}) {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/lipila/initiate-album', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not start album payment.');
  return data as {
    adminBypass?: boolean;
    freePublish?: boolean;
    verified?: boolean;
    album?: Record<string, unknown>;
    status?: string;
    amount: number;
    currency: string;
    paymentReference?: string;
    checkoutUrl?: string;
    message?: string;
  };
}

export async function checkAlbumPaymentStatusApi(referenceId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/payments/lipila/album/status/${encodeURIComponent(referenceId)}`, {
    headers,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Unable to verify album payment status.');
  return data as {
    status: string;
    verified?: boolean;
    albumId?: string;
    album?: Record<string, unknown>;
    failureReason?: string;
    message?: string;
  };
}

export async function updateAlbumApi(albumId: string, patch: Record<string, unknown>) {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/albums/${encodeURIComponent(albumId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not update album.');
  return data;
}

export async function fetchAdminAlbumsOverviewApi() {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/albums/overview', { headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to load admin albums overview.');
  return data;
}

export async function adminSetAlbumPublishStatusApi(albumId: string, isPublished: boolean) {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/albums/${encodeURIComponent(albumId)}/publish-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ isPublished }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to update album publish status.');
  return data;
}
