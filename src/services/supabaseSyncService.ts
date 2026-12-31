import { auth } from '../lib/supabaseAuthCompat';
import {
  getSupabaseAccessToken,
  getSupabaseAuthSessionUser,
  supabaseDirectDelete,
  supabaseDirectUpsert,
  type SupabaseTableName,
} from '../lib/supabase';

export interface SupabaseAdminStatusResponse {
  ok: boolean;
  configured: boolean;
  writeConfigured: boolean;
  writeKeyKind?: string;
  writeKeyValid?: boolean;
  writeKeyMessage?: string;
  secretSource?: 'env' | 'encrypted_store' | 'none';
  detectedSecretEnvName?: string | null;
  publicPrefixedSecretWarning?: boolean;
  matchingEnvKeyNames?: string[];
  vercelEnv?: string | null;
  isServerless?: boolean;
  maskedWriteKey?: string;
  hasSavedOverride?: boolean;
  manuallyDisconnected?: boolean;
  url: string;
  tableCounts: Record<SupabaseTableName, number>;
  totalRows: number;
  storageBuckets: string[];
  error?: string;
}

export interface SupabasePushTableResult {
  table: SupabaseTableName;
  attempted: number;
  pushed: number;
  error?: string;
}

export interface SupabasePushResponse {
  ok: boolean;
  results: SupabasePushTableResult[];
  totalPushed: number;
  writeKeyKind?: string;
  error?: string;
}

export async function getSupabaseSyncAuthHeaders(extraHeaders?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(extraHeaders || {}) };
  if (auth.currentUser) {
    const token = await auth.currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  const sbToken = await getSupabaseAccessToken();
  if (sbToken) {
    headers['X-Supabase-Access-Token'] = sbToken;
  }
  return headers;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  return getSupabaseSyncAuthHeaders();
}

export async function fetchSupabaseAdminStatus(): Promise<SupabaseAdminStatusResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/supabase/status', { headers });
  const data = (await res.json().catch(() => ({}))) as SupabaseAdminStatusResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load Supabase status.');
  }
  return data;
}

export async function saveSupabaseWriteKey(
  secretKey: string,
  url?: string
): Promise<{ ok: boolean; persistedToFirestore?: boolean; status: SupabaseAdminStatusResponse; message?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/supabase/config', {
    method: 'POST',
    headers,
    body: JSON.stringify({ secretKey, ...(url ? { url } : {}) }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    persistedToFirestore?: boolean;
    status?: SupabaseAdminStatusResponse;
    message?: string;
    error?: string;
  };
  if (!res.ok || !data.status) {
    throw new Error(data.error || 'Unable to verify and save Supabase write key.');
  }
  return {
    ok: true,
    persistedToFirestore: data.persistedToFirestore,
    status: data.status,
    message: data.message,
  };
}

export async function clearSupabaseWriteKey(): Promise<SupabaseAdminStatusResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/supabase/config', {
    method: 'DELETE',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    status?: SupabaseAdminStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.status) {
    throw new Error(data.error || 'Unable to clear saved Supabase write key.');
  }
  return data.status;
}

export async function pushCollectionsToSupabase(
  collections: Partial<Record<SupabaseTableName, Record<string, unknown>[]>>
): Promise<SupabasePushResponse> {
  // If signed directly into Supabase Auth, write straight to Supabase via RLS (no Vercel secret key needed)
  const sbUser = await getSupabaseAuthSessionUser();
  let directFailure: SupabasePushResponse | null = null;
  if (sbUser) {
    const results: SupabasePushTableResult[] = [];
    let totalPushed = 0;
    let firstError: string | undefined;
    for (const [table, items] of Object.entries(collections) as Array<[SupabaseTableName, Record<string, unknown>[] | undefined]>) {
      if (!Array.isArray(items) || items.length === 0) continue;
      let pushed = 0;
      let tableErr: string | undefined;
      for (const item of items) {
        const res = await supabaseDirectUpsert(table, item);
        if (res.ok) pushed += 1;
        else {
          tableErr = tableErr || res.error || 'RLS denied direct write.';
          firstError = firstError || `${table}: ${tableErr}`;
        }
      }
      totalPushed += pushed;
      results.push({ table, attempted: items.length, pushed, ...(tableErr ? { error: tableErr } : {}) });
    }
    directFailure = {
      ok: results.every((r) => !r.error),
      results,
      totalPushed,
      writeKeyKind: 'supabase_auth_rls',
      ...(firstError ? { error: firstError } : {}),
    };
    if (totalPushed > 0 || !auth.currentUser) {
      return directFailure;
    }
  }

  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/supabase/push', {
    method: 'POST',
    headers,
    body: JSON.stringify({ collections }),
  });
  const data = (await res.json().catch(() => ({}))) as SupabasePushResponse & { error?: string };
  if (!res.ok && !Array.isArray(data.results)) {
    if (directFailure?.error) {
      return {
        ...directFailure,
        error: `Direct Supabase Auth write failed (${directFailure.error}). Run the One-Time SQL in Admin → Supabase Sync (with your email in the admin policy) or configure SUPABASE_SECRET_KEY in Vercel Production.`,
      };
    }
    throw new Error(data.error || 'Failed to push data to Supabase.');
  }
  if (!data.ok && data.totalPushed === 0 && data.writeKeyKind === 'missing' && directFailure?.error) {
    return {
      ...directFailure,
      error: `Direct Supabase Auth write failed (${directFailure.error}). Run the One-Time SQL in Admin → Supabase Sync (making sure ${sbUser?.email || 'your email'} is in the admin policy) or configure SUPABASE_SECRET_KEY in Vercel Production and Redeploy.`,
    };
  }
  return data;
}

export async function mirrorSingleItemToSupabase(
  table: SupabaseTableName,
  record: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  const sbUser = await getSupabaseAuthSessionUser();
  let directErr: string | undefined;
  if (sbUser) {
    const direct = await supabaseDirectUpsert(table, record);
    if (direct.ok) return { ok: true };
    directErr = direct.error;
  }
  if (!auth.currentUser) {
    return { ok: false, error: directErr || 'Sign-in required.' };
  }
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/admin/supabase/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({ collections: { [table]: [record] } }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || directErr || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : directErr || 'Network error updating Supabase.' };
  }
}

export async function mirrorDeleteToSupabase(
  table: SupabaseTableName,
  id: string
): Promise<{ ok: boolean; error?: string }> {
  if (!id) return { ok: false, error: 'Missing record ID.' };
  const sbUser = await getSupabaseAuthSessionUser();
  let directErr: string | undefined;
  if (sbUser) {
    const direct = await supabaseDirectDelete(table, id);
    if (direct.ok) return { ok: true };
    directErr = direct.error;
  }
  if (!auth.currentUser) {
    return { ok: false, error: directErr || 'Sign-in required to delete from Supabase.' };
  }
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/supabase/delete', {
      method: 'POST',
      headers,
      body: JSON.stringify({ table, id }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || directErr || `Delete failed (HTTP ${res.status}).` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : directErr || 'Network error deleting from Supabase.' };
  }
}

export async function syncOwnItemToSupabase(
  table: SupabaseTableName,
  record: Record<string, unknown>,
  opts?: { uploadAuthToken?: string; forceServerGate?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  if (!record) return { ok: false, error: 'Missing record payload.' };
  const enforceServerPaymentGate =
    Boolean(opts?.forceServerGate || opts?.uploadAuthToken) ||
    table === 'music_tracks' ||
    table === 'videos';
  const sbUser = await getSupabaseAuthSessionUser();
  let directErr: string | undefined;
  if (sbUser && !enforceServerPaymentGate) {
    const direct = await supabaseDirectUpsert(table, record);
    if (direct.ok) return { ok: true };
    directErr = direct.error;
  }
  if (!auth.currentUser) {
    if (sbUser && !enforceServerPaymentGate) {
      return { ok: false, error: directErr || 'Sign-in required to save to Supabase.' };
    }
    return { ok: false, error: directErr || 'Sign-in required to save to Supabase.' };
  }
  try {
    let lastError = directErr || 'Network error saving to Supabase.';
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/supabase/upsert', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            table,
            record,
            ...(opts?.uploadAuthToken ? { uploadAuthToken: opts.uploadAuthToken } : {}),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (res.ok && data.ok) {
          return { ok: true };
        }
        lastError = data.error || directErr || `Update failed (HTTP ${res.status}).`;
        const transientHttp = res.status === 408 || res.status === 429 || res.status >= 500;
        if (!transientHttp || attempt >= 3) {
          return { ok: false, error: lastError };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : directErr || 'Network error saving to Supabase.';
        if (attempt >= 3) {
          return { ok: false, error: lastError };
        }
      }
      await new Promise((r) => setTimeout(r, 450 * attempt));
    }
    return { ok: false, error: lastError };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : directErr || 'Network error saving to Supabase.' };
  }
}

export async function migrateLocalMediaToSupabase(): Promise<{
  ok: boolean;
  bucket?: string;
  uploaded: string[];
  skipped: string[];
  errors: string[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/supabase/migrate-media', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    bucket?: string;
    uploaded?: string[];
    skipped?: string[];
    errors?: string[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Could not migrate local media to Supabase Storage.');
  }
  return {
    ok: Boolean(data.ok),
    bucket: data.bucket,
    uploaded: Array.isArray(data.uploaded) ? data.uploaded : [],
    skipped: Array.isArray(data.skipped) ? data.skipped : [],
    errors: Array.isArray(data.errors) ? data.errors : [],
  };
}

export async function toggleFollowInSupabase(
  targetUid: string,
  action: 'follow' | 'unfollow' | 'toggle' = 'toggle',
  meta?: { displayName?: string; avatarUrl?: string }
): Promise<{
  ok: boolean;
  code?: string;
  following?: boolean;
  followingIds?: string[];
  followerIds?: string[];
  followersCount?: number;
  followingCount?: number;
  error?: string;
}> {
  if (!auth.currentUser) return { ok: false, code: 'unauthenticated', error: 'Sign in required.' };
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/supabase/follow', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetUid,
        action,
        ...(meta?.displayName ? { displayName: meta.displayName } : {}),
        ...(meta?.avatarUrl ? { avatarUrl: meta.avatarUrl } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      following?: boolean;
      followingIds?: string[];
      followerIds?: string[];
      followersCount?: number;
      followingCount?: number;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        code: data.code || (res.status === 503 ? 'write_unconfigured' : `http_${res.status}`),
        error: data.error || 'Could not update follow status.',
      };
    }
    return {
      ok: true,
      following: data.following,
      followingIds: Array.isArray(data.followingIds) ? data.followingIds : undefined,
      followerIds: Array.isArray(data.followerIds) ? data.followerIds : undefined,
      followersCount: typeof data.followersCount === 'number' ? data.followersCount : undefined,
      followingCount: typeof data.followingCount === 'number' ? data.followingCount : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'network_error',
      error: err instanceof Error ? err.message : 'Network error updating follow status.',
    };
  }
}

export async function autoFollowAdminsInSupabase(payload: {
  profile?: Record<string, unknown>;
  artistProfile?: Record<string, unknown>;
  backfillAll?: boolean;
}): Promise<{
  ok: boolean;
  followedAdminIds?: string[];
  followingIds?: string[];
  followingCount?: number;
  backfilledUsersCount?: number;
  error?: string;
}> {
  if (!auth.currentUser) return { ok: false, error: 'Sign in required.' };
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/supabase/auto-follow-admins', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      followedAdminIds?: string[];
      followingIds?: string[];
      followingCount?: number;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Could not auto-follow admin accounts.' };
    }
    return {
      ok: true,
      followedAdminIds: Array.isArray(data.followedAdminIds) ? data.followedAdminIds : [],
      followingIds: Array.isArray(data.followingIds) ? data.followingIds : [],
      followingCount: typeof data.followingCount === 'number' ? data.followingCount : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error.' };
  }
}

export async function syncAdminSupabaseAuthAccount(
  password: string
): Promise<{ ok: boolean; action?: 'created' | 'updated'; user?: { id: string; email: string }; error?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/supabase/auth-sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    action?: 'created' | 'updated';
    user?: { id: string; email: string };
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Unable to sync administrator account to Supabase Auth.' };
  }
  return { ok: true, action: data.action, user: data.user };
}
