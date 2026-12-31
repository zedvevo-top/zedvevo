import { auth } from '../lib/supabaseAuthCompat';
import type {
  DiscoveredFacebookPageItem,
  FacebookFeedPost,
  FacebookPageAdminItem,
  FacebookPagePublicItem,
  FacebookSyncLogItem,
} from '../types';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export async function fetchPublicFacebookFeed(params?: {
  pageId?: string;
  mediaType?: 'all' | 'photo' | 'video' | 'link';
  cursor?: number;
  limit?: number;
}): Promise<{
  posts: FacebookFeedPost[];
  pages: FacebookPagePublicItem[];
  total: number;
  nextCursor: number | null;
  hasMore: boolean;
  lastSyncedAt: string | null;
}> {
  const qs = new URLSearchParams();
  if (params?.pageId && params.pageId !== 'all') qs.set('pageId', params.pageId);
  if (params?.mediaType && params.mediaType !== 'all') qs.set('mediaType', params.mediaType);
  if (typeof params?.cursor === 'number' && params.cursor > 0) qs.set('cursor', String(params.cursor));
  if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));

  const res = await fetch(`/api/facebook-pages/feed${qs.toString() ? `?${qs.toString()}` : ''}`, {
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as {
    posts?: FacebookFeedPost[];
    pages?: FacebookPagePublicItem[];
    total?: number;
    nextCursor?: number | null;
    hasMore?: boolean;
    lastSyncedAt?: string | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load Facebook Pages feed.');
  }
  return {
    posts: Array.isArray(data.posts) ? data.posts : [],
    pages: Array.isArray(data.pages) ? data.pages : [],
    total: Number(data.total || 0),
    nextCursor: typeof data.nextCursor === 'number' ? data.nextCursor : null,
    hasMore: Boolean(data.hasMore),
    lastSyncedAt: data.lastSyncedAt || null,
  };
}

export async function fetchAdminFacebookPages(): Promise<{
  pages: FacebookPageAdminItem[];
  logs: FacebookSyncLogItem[];
  totalPosts: number;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/facebook-pages', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as {
    pages?: FacebookPageAdminItem[];
    logs?: FacebookSyncLogItem[];
    totalPosts?: number;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Failed to load connected Facebook Pages.');
  return {
    pages: Array.isArray(data.pages) ? data.pages : [],
    logs: Array.isArray(data.logs) ? data.logs : [],
    totalPosts: Number(data.totalPosts || 0),
  };
}

export async function connectAdminFacebookPage(payload: {
  pageInput: string;
  pageAccessToken?: string;
  customDisplayName?: string;
  autoSyncEnabled?: boolean;
  syncIntervalMinutes?: number;
}): Promise<{
  ok: boolean;
  page?: FacebookPageAdminItem;
  message: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/facebook-pages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    page?: FacebookPageAdminItem;
    message?: string;
    error?: string;
  };
  if (!res.ok && !data.message) {
    throw new Error(data.error || 'Failed to connect Facebook Page.');
  }
  return {
    ok: Boolean(res.ok && data.ok),
    page: data.page,
    message: data.message || data.error || 'Unable to connect Facebook Page.',
  };
}

export async function discoverAdminFacebookPages(
  userAccessToken: string,
  saveUserToken = false
): Promise<{
  ok: boolean;
  pages: DiscoveredFacebookPageItem[];
  savedUserToken?: boolean;
  message: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/facebook-pages/discover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ userAccessToken, saveUserToken }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    pages?: DiscoveredFacebookPageItem[];
    savedUserToken?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok && !data.message) {
    throw new Error(data.error || 'Failed to discover Facebook Pages.');
  }
  return {
    ok: Boolean(res.ok && data.ok),
    pages: Array.isArray(data.pages) ? data.pages : [],
    savedUserToken: Boolean(data.savedUserToken),
    message: data.message || data.error || 'Discovery request failed.',
  };
}

export async function connectDiscoveredFacebookPages(payload: {
  selectionTokens: string[];
  autoSyncEnabled?: boolean;
  syncIntervalMinutes?: number;
}): Promise<{
  ok: boolean;
  connected: number;
  failed: number;
  results: Array<{ pageId: string; pageName: string; ok: boolean; message: string }>;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/facebook-pages/connect-discovered', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    connected?: number;
    failed?: number;
    results?: Array<{ pageId: string; pageName: string; ok: boolean; message: string }>;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Failed to connect selected Facebook Pages.');
  return {
    ok: Boolean(data.ok),
    connected: Number(data.connected || 0),
    failed: Number(data.failed || 0),
    results: Array.isArray(data.results) ? data.results : [],
  };
}

export async function updateAdminFacebookPage(
  id: string,
  patch: {
    customDisplayName?: string;
    enabled?: boolean;
    autoSyncEnabled?: boolean;
    syncIntervalMinutes?: number;
    pageAccessToken?: string;
  }
): Promise<{ ok: boolean; page?: FacebookPageAdminItem; message: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/facebook-pages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    page?: FacebookPageAdminItem;
    message?: string;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || data.message || 'Failed to update Facebook Page.');
  return {
    ok: Boolean(data.ok),
    page: data.page,
    message: data.message || 'Saved.',
  };
}

export async function deleteAdminFacebookPage(id: string, deletePosts = true): Promise<{ ok: boolean; message: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/admin/facebook-pages/${encodeURIComponent(id)}?deletePosts=${deletePosts ? 'true' : 'false'}`,
    { method: 'DELETE', headers }
  );
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
  if (!res.ok) throw new Error(data.error || data.message || 'Failed to remove Facebook Page.');
  return { ok: Boolean(data.ok), message: data.message || 'Removed.' };
}

export async function testAdminFacebookPage(id: string): Promise<{
  ok: boolean;
  page?: FacebookPageAdminItem;
  message: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/facebook-pages/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    page?: FacebookPageAdminItem;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    page: data.page,
    message: data.message || data.error || 'Connection test failed.',
  };
}

export async function syncAdminFacebookPage(
  id: string,
  opts?: { loadOlder?: boolean }
): Promise<{
  ok: boolean;
  fetchedCount: number;
  newCount: number;
  updatedCount: number;
  hasMoreOlder: boolean;
  page?: FacebookPageAdminItem;
  message: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/facebook-pages/${encodeURIComponent(id)}/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ loadOlder: Boolean(opts?.loadOlder) }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    fetchedCount?: number;
    newCount?: number;
    updatedCount?: number;
    hasMoreOlder?: boolean;
    page?: FacebookPageAdminItem;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    fetchedCount: Number(data.fetchedCount || 0),
    newCount: Number(data.newCount || 0),
    updatedCount: Number(data.updatedCount || 0),
    hasMoreOlder: Boolean(data.hasMoreOlder),
    page: data.page,
    message: data.message || data.error || 'Sync failed.',
  };
}

export async function syncAllAdminFacebookPages(): Promise<{
  totalPages: number;
  succeeded: number;
  failed: number;
  newPosts: number;
  results: Array<{ pageDocId: string; pageName: string; ok: boolean; message: string; newCount: number }>;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/facebook-pages/sync-all', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    totalPages?: number;
    succeeded?: number;
    failed?: number;
    newPosts?: number;
    results?: Array<{ pageDocId: string; pageName: string; ok: boolean; message: string; newCount: number }>;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Failed to sync Facebook Pages.');
  return {
    totalPages: Number(data.totalPages || 0),
    succeeded: Number(data.succeeded || 0),
    failed: Number(data.failed || 0),
    newPosts: Number(data.newPosts || 0),
    results: Array.isArray(data.results) ? data.results : [],
  };
}
