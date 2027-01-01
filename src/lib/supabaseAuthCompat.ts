import type { Session, User as SupabaseUser } from '@supabase/supabase-js';
import {
  getSupabaseAccessToken,
  getSupabaseAuthClient,
  getSupabaseConfig,
  hasOAuthCallbackInUrl,
  hasStoredSupabaseSession,
  readStoredSupabaseSession,
  SUPABASE_AUTH_STORAGE_KEY,
} from './supabase';

export interface SupabaseProviderData {
  providerId: string;
  email: string | null;
}

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  providerData: SupabaseProviderData[];
  metadata: {
    creationTime?: string;
    lastSignInTime?: string;
  };
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  reload: () => Promise<void>;
}

export interface UserCredential {
  user: User;
}

export interface AuthClient {
  currentUser: User | null;
  signOut: () => Promise<void>;
  authStateReady: () => Promise<void>;
}

function mapSupabaseUser(sbUser: SupabaseUser | null | undefined): User | null {
  if (!sbUser?.id) return null;
  const meta = (sbUser.user_metadata || {}) as Record<string, unknown>;
  const displayName =
    typeof meta.full_name === 'string' && meta.full_name.trim()
      ? meta.full_name.trim()
      : typeof meta.name === 'string' && meta.name.trim()
        ? meta.name.trim()
        : typeof meta.display_name === 'string' && meta.display_name.trim()
          ? meta.display_name.trim()
          : sbUser.email
            ? sbUser.email.split('@')[0]
            : null;
  const photoURL =
    typeof meta.avatar_url === 'string' && meta.avatar_url.trim()
      ? meta.avatar_url.trim()
      : typeof meta.picture === 'string' && meta.picture.trim()
        ? meta.picture.trim()
        : null;
  const providers: SupabaseProviderData[] = Array.isArray(sbUser.identities) && sbUser.identities.length > 0
    ? sbUser.identities.map((ident) => ({
        providerId: ident.provider || 'email',
        email: sbUser.email || null,
      }))
    : [
        {
          providerId:
            typeof sbUser.app_metadata?.provider === 'string'
              ? sbUser.app_metadata.provider
              : 'email',
          email: sbUser.email || null,
        },
      ];

  return {
    uid: sbUser.id,
    email: sbUser.email || null,
    displayName,
    photoURL,
    emailVerified: Boolean(sbUser.email_confirmed_at || sbUser.confirmed_at),
    isAnonymous: Boolean(sbUser.is_anonymous),
    tenantId: null,
    providerData: providers,
    metadata: {
      creationTime: sbUser.created_at,
      lastSignInTime: sbUser.last_sign_in_at,
    },
    getIdToken: async (forceRefresh?: boolean): Promise<string> => {
      if (forceRefresh) {
        const client = getSupabaseAuthClient();
        if (client) {
          const { data } = await client.auth.refreshSession().catch(() => ({ data: { session: null } }));
          if (data?.session?.access_token) return data.session.access_token;
        }
      }
      const token = await getSupabaseAccessToken();
      if (token) return token;
      const client = getSupabaseAuthClient();
      if (client) {
        const { data } = await client.auth.getSession().catch(() => ({ data: { session: null } }));
        if (data?.session?.access_token) return data.session.access_token;
      }
      return '';
    },
    reload: async (): Promise<void> => {
      const client = getSupabaseAuthClient();
      if (!client) return;
      const { data } = await client.auth.getUser().catch(() => ({ data: { user: null } }));
      if (data?.user && auth.currentUser?.uid === data.user.id) {
        setCurrentUser(mapSupabaseUser(data.user));
      }
    },
  };
}

type AuthListener = (user: User | null) => void;
const authListeners = new Set<AuthListener>();
type RecoveryListener = () => void;
const recoveryListeners = new Set<RecoveryListener>();
let authSubscriptionReady = false;
let pendingPasswordRecovery = false;

function urlLooksLikeRecovery(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const hash = (window.location.hash || '').toLowerCase();
    const search = (window.location.search || '').toLowerCase();
    return hash.includes('type=recovery') || search.includes('type=recovery');
  } catch {
    return false;
  }
}

function clearRecoveryUrlParams(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    const sensitiveParams = ['code', 'state', 'token_hash', 'type', 'access_token', 'refresh_token', 'expires_at', 'expires_in', 'provider_token', 'error', 'error_code', 'error_description'];
    let changed = false;
    for (const key of sensitiveParams) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (url.hash && /type=recovery|access_token=|refresh_token=|error_description=/i.test(url.hash)) {
      url.hash = '';
      changed = true;
    }
    if (changed) {
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // Ignore history API errors
  }
}

export function consumeOAuthErrorFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const hashRaw = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
    const hashParams = new URLSearchParams(hashRaw);
    const errCode = url.searchParams.get('error') || hashParams.get('error') || '';
    const errDesc =
      url.searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      '';
    if (!errCode && !errDesc) return null;

    const cleanParams = ['error', 'error_code', 'error_description', 'state'];
    for (const k of cleanParams) {
      url.searchParams.delete(k);
    }
    if (hashParams.has('error') || hashParams.has('error_description')) {
      url.hash = '';
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);

    const decoded = decodeURIComponent(errDesc.replace(/\+/g, ' ')).trim();
    return friendlyAuthError(decoded || errCode, errCode).message;
  } catch {
    return null;
  }
}

const authErrorListeners = new Set<(message: string) => void>();
let lastAuthError: string | null = null;
let authInitialized = false;
let explicitSignOutInProgress = false;
const oauthCallbackAtBoot = hasOAuthCallbackInUrl();
let pendingOAuthSuccessRedirect = false;

export function hadOAuthCallbackAtBoot(): boolean {
  return oauthCallbackAtBoot;
}

export function consumePendingOAuthRedirect(): boolean {
  if (!pendingOAuthSuccessRedirect) return false;
  pendingOAuthSuccessRedirect = false;
  return true;
}

function emitAuthError(message: string): void {
  const clean = (message || '').trim();
  if (!clean) return;
  lastAuthError = clean;
  for (const listener of Array.from(authErrorListeners)) {
    try {
      listener(clean);
    } catch {
      // Ignore listener errors
    }
  }
}

export function onAuthError(callback: (message: string) => void): () => void {
  authErrorListeners.add(callback);
  if (lastAuthError) {
    const msg = lastAuthError;
    lastAuthError = null;
    queueMicrotask(() => callback(msg));
  }
  return () => {
    authErrorListeners.delete(callback);
  };
}

function notifyPasswordRecovery(): void {
  pendingPasswordRecovery = true;
  for (const listener of Array.from(recoveryListeners)) {
    try {
      listener();
    } catch {
      // Ignore individual listener errors
    }
  }
}

function setCurrentUser(user: User | null): void {
  auth.currentUser = user;
  for (const listener of Array.from(authListeners)) {
    try {
      listener(user);
    } catch {
      // Ignore individual listener errors
    }
  }
}

function readHydratedStoredUser(): User | null {
  try {
    const stored = readStoredSupabaseSession();
    if (stored?.user?.id && stored?.refresh_token) {
      return mapSupabaseUser(stored.user as unknown as SupabaseUser);
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function ensureAuthSubscription(): void {
  if (authSubscriptionReady) return;
  if (urlLooksLikeRecovery()) {
    pendingPasswordRecovery = true;
  }
  const client = getSupabaseAuthClient();
  if (!client) return;
  authSubscriptionReady = true;
  client.auth.onAuthStateChange((event, session: Session | null) => {
    const mapped = mapSupabaseUser(session?.user);
    if (event === 'PASSWORD_RECOVERY') {
      if (mapped) setCurrentUser(mapped);
      notifyPasswordRecovery();
      return;
    }
    if (event === 'SIGNED_IN') {
      if (mapped) {
        if (oauthCallbackAtBoot) {
          pendingOAuthSuccessRedirect = true;
        }
        setCurrentUser(mapped);
      }
      return;
    }
    if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
      if (mapped) {
        setCurrentUser(mapped);
      }
      return;
    }
    if (event === 'SIGNED_OUT') {
      // Only log out when deliberately signed out or when no valid session remains in storage
      if (explicitSignOutInProgress || !hasStoredSupabaseSession()) {
        setCurrentUser(null);
      }
      return;
    }
    if (event === 'INITIAL_SESSION') {
      if (mapped) {
        setCurrentUser(mapped);
      } else if (authInitialized && !oauthCallbackAtBoot && !hasStoredSupabaseSession()) {
        setCurrentUser(null);
      }
    }
  });
}

export function onPasswordRecovery(callback: RecoveryListener): () => void {
  ensureAuthSubscription();
  recoveryListeners.add(callback);
  if (pendingPasswordRecovery) {
    queueMicrotask(() => {
      if (pendingPasswordRecovery) callback();
    });
  }
  return () => {
    recoveryListeners.delete(callback);
  };
}

let authReadyPromise: Promise<void> | null = null;

async function handleImplicitHashSessionIfPresent(
  client: NonNullable<ReturnType<typeof getSupabaseAuthClient>>
): Promise<boolean> {
  if (typeof window === 'undefined' || !window.location.hash) return false;
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  if (!hashRaw.includes('access_token=')) return false;
  const params = new URLSearchParams(hashRaw);
  const accessToken = params.get('access_token') || '';
  const refreshToken = params.get('refresh_token') || '';
  const typeParam = (params.get('type') || '').toLowerCase();
  if (!accessToken || !refreshToken) return false;
  try {
    const { data, error } = await client.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) {
      emitAuthError(friendlyAuthError(error.message, (error as { code?: string }).code).message);
      clearRecoveryUrlParams();
      return false;
    }
    if (data?.session?.user) {
      auth.currentUser = mapSupabaseUser(data.session.user);
      if (typeParam === 'recovery') {
        notifyPasswordRecovery();
      } else {
        pendingOAuthSuccessRedirect = true;
      }
    }
    clearRecoveryUrlParams();
    return true;
  } catch (err) {
    emitAuthError(
      friendlyAuthError(err instanceof Error ? err.message : String(err)).message
    );
    clearRecoveryUrlParams();
    return false;
  }
}

async function handlePkceCodeCallbackIfPresent(
  client: NonNullable<ReturnType<typeof getSupabaseAuthClient>>
): Promise<'handled' | 'error' | 'none'> {
  if (typeof window === 'undefined') return 'none';
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return 'none';
  }
  // If Supabase/Google returned an OAuth error in query or hash, let consumeOAuthErrorFromUrl surface it
  if (
    url.searchParams.has('error') ||
    url.searchParams.has('error_description') ||
    /error=|error_description=/i.test(url.hash || '')
  ) {
    return 'none';
  }
  const code = (url.searchParams.get('code') || '').trim();
  if (!code) return 'none';

  const typeParam = (url.searchParams.get('type') || '').toLowerCase();
  const hasCodeVerifier = (() => {
    try {
      return Boolean(window.localStorage?.getItem(`${SUPABASE_AUTH_STORAGE_KEY}-code-verifier`));
    } catch {
      return false;
    }
  })();

  if (!hasCodeVerifier) {
    // Check if an existing valid session already completed this sign-in in another step
    const { data: existingData } = await client.auth.getSession().catch(() => ({ data: { session: null } }));
    clearRecoveryUrlParams();
    if (existingData?.session?.user) {
      auth.currentUser = mapSupabaseUser(existingData.session.user);
      pendingOAuthSuccessRedirect = true;
      return 'handled';
    }
    emitAuthError(
      'Google sign-in could not be verified because the browser session changed during redirect. Please start Google sign-in again from https://zedvevo.xyz.'
    );
    return 'error';
  }

  try {
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error) {
      const msg = friendlyAuthError(error.message, (error as { code?: string }).code).message;
      emitAuthError(msg);
      clearRecoveryUrlParams();
      return 'error';
    }
    if (data?.session?.user) {
      auth.currentUser = mapSupabaseUser(data.session.user);
      if (typeParam === 'recovery') {
        notifyPasswordRecovery();
      } else {
        pendingOAuthSuccessRedirect = true;
      }
      clearRecoveryUrlParams();
      return 'handled';
    }
    emitAuthError('Google sign-in completed without returning a session. Please try again.');
    clearRecoveryUrlParams();
    return 'error';
  } catch (err) {
    emitAuthError(friendlyAuthError(err instanceof Error ? err.message : String(err)).message);
    clearRecoveryUrlParams();
    return 'error';
  }
}

function ensureAuthReady(): Promise<void> {
  if (authReadyPromise) return authReadyPromise;
  const client = getSupabaseAuthClient();
  if (!client) {
    authInitialized = true;
    authReadyPromise = Promise.resolve();
    return authReadyPromise;
  }
  ensureAuthSubscription();
  authReadyPromise = (async () => {
    try {
      const pkceResult = await handlePkceCodeCallbackIfPresent(client);
      if (pkceResult === 'none') {
        const handledHash = await handleImplicitHashSessionIfPresent(client);
        if (!handledHash) {
          const { data, error } = await client.auth.getSession();
          if (error && oauthCallbackAtBoot) {
            emitAuthError(friendlyAuthError(error.message, (error as { code?: string }).code).message);
          }
          const mapped = mapSupabaseUser(data?.session?.user);
          if (mapped) {
            auth.currentUser = mapped;
            if (oauthCallbackAtBoot) {
              pendingOAuthSuccessRedirect = true;
            }
          } else if (hasStoredSupabaseSession()) {
            // Keep locally stored user on transient network failure instead of auto-logging out
            const hydrated = readHydratedStoredUser();
            if (hydrated) {
              auth.currentUser = hydrated;
            }
          } else {
            auth.currentUser = null;
          }
        }
      } else if (pkceResult === 'error' && !hasStoredSupabaseSession()) {
        auth.currentUser = null;
      }
    } catch (err) {
      if (oauthCallbackAtBoot) {
        emitAuthError(friendlyAuthError(err instanceof Error ? err.message : String(err)).message);
      }
      if (!hasStoredSupabaseSession()) {
        auth.currentUser = null;
      } else if (!auth.currentUser) {
        auth.currentUser = readHydratedStoredUser();
      }
    } finally {
      authInitialized = true;
    }
  })();
  return authReadyPromise;
}

export const auth: AuthClient = {
  currentUser: readHydratedStoredUser(),
  signOut: async () => {
    await signOut();
  },
  authStateReady: () => ensureAuthReady(),
};

function friendlyAuthError(raw?: string, code?: string, fallback?: string): Error {
  const msg = (raw || '').trim();
  const lower = msg.toLowerCase();
  const lowerCode = (code || '').trim().toLowerCase();

  const makeErr = (text: string): Error => {
    const err = new Error(text) as Error & { code?: string };
    if (code) err.code = code;
    return err;
  };

  if (lower.includes('invalid login credentials') || lower.includes('invalid credentials')) {
    return makeErr(
      'Invalid email or password. If you previously signed in with Google or before the Supabase migration, tap "Set / Reset Email Password" or create an account.'
    );
  }
  if (lower.includes('email not confirmed')) {
    return makeErr('Please confirm your email address using the link sent to your inbox, then sign in.');
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return makeErr('An account with this email already exists. Please sign in or reset your password.');
  }
  if (
    lowerCode === 'over_email_send_rate_limit' ||
    lower.includes('email rate limit') ||
    lower.includes('rate limit exceeded')
  ) {
    return makeErr(
      'Password reset email limit reached. Please wait a while before trying again (Supabase limits hourly emails unless custom SMTP is configured).'
    );
  }
  if (lower.includes('rate limit') || lower.includes('too many requests') || lowerCode === 'over_request_rate_limit') {
    return makeErr('Too many attempts. Please wait a few minutes and try again.');
  }
  if (
    msg === '{}' ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower.includes('gateway timeout') ||
    lower.includes('bad gateway') ||
    lower.includes('service unavailable')
  ) {
    return makeErr(
      'The email server timed out or returned an empty response while sending the email. Check your SMTP host, port (587 TLS / 465 SSL), username, password (or App Password), and Sender Email in Supabase Dashboard → Authentication → SMTP Settings.'
    );
  }
  if (
    lower.includes('error sending recovery email') ||
    lower.includes('error sending confirmation') ||
    lower.includes('error sending magic link') ||
    lower.includes('smtp')
  ) {
    return makeErr(
      'Could not send the password reset email right now. Please check email / SMTP settings in Supabase Dashboard → Authentication.'
    );
  }
  if (lower.includes('redirect') && (lower.includes('not allowed') || lower.includes('invalid') || lower.includes('uri'))) {
    return makeErr(
      'This app URL is not yet allowed in Supabase Auth redirect settings. Add this domain under Supabase Dashboard → Authentication → URL Configuration.'
    );
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid email')) {
    return makeErr('Please enter a valid email address.');
  }
  if (lower.includes('password should be at least') || lower.includes('weak password') || lowerCode === 'weak_password') {
    return makeErr('Password must be at least 6 characters.');
  }
  if (lower.includes('different from the old password') || lowerCode === 'same_password') {
    return makeErr('New password must be different from your current password.');
  }
  if (
    lower.includes('auth session missing') ||
    lower.includes('session expired') ||
    lower.includes('invalid recovery') ||
    lower.includes('token has expired') ||
    lowerCode === 'otp_expired'
  ) {
    return makeErr('This password reset link has expired or is invalid. Please request a new password reset email.');
  }
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('unable to reach supabase')
  ) {
    return makeErr('Network error while connecting to the sign-in service. Check your connection and try again.');
  }
  if (lower.includes('unsupported provider') || lower.includes('provider is not enabled')) {
    return makeErr(
      'Google sign-in is not yet enabled in Supabase Auth. Please sign in with Email & Password, or enable Google in Supabase Dashboard → Authentication → Providers.'
    );
  }
  if (lower.includes('access_denied') || lower.includes('user canceled') || lower.includes('user cancelled')) {
    return makeErr('Google sign-in was cancelled. You can try again or sign in with Email & Password.');
  }
  if (lower.includes('bad_oauth_callback') || lower.includes('invalid oauth')) {
    return makeErr('Google sign-in callback could not be completed. Please verify the authorized redirect URL in Google Cloud Console and Supabase Auth.');
  }
  if (
    lower.includes('code verifier') ||
    lower.includes('code_verifier') ||
    lower.includes('bad_code_verifier') ||
    lower.includes('flow state') ||
    lower.includes('flow_state_not_found') ||
    lower.includes('bad_oauth_state') ||
    lower.includes('invalid grant')
  ) {
    return makeErr(
      'Google sign-in session expired or changed domain during redirect. Please always sign in from https://www.zedvevo.xyz in the same browser tab and try again.'
    );
  }
  return makeErr(
    msg && msg !== '{}' ? msg : fallback || 'Authentication failed. Please try again.'
  );
}

function getSafeAuthRedirectUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const origin = window.location.origin;
  if (!origin || !/^https?:\/\//i.test(origin)) return undefined;
  return `${origin}/`;
}

export function onAuthStateChanged(
  _authClient: AuthClient,
  callback: AuthListener
): () => void {
  ensureAuthSubscription();
  authListeners.add(callback);

  const client = getSupabaseAuthClient();
  if (!client) {
    queueMicrotask(() => callback(null));
    return () => {
      authListeners.delete(callback);
    };
  }

  let active = true;
  // Wait for single-flight session & OAuth callback verification before emitting state
  // so PKCE callbacks (?code=...) never trigger a premature null/logout event.
  void ensureAuthReady().then(() => {
    if (!active) return;
    callback(auth.currentUser);
  });

  return () => {
    active = false;
    authListeners.delete(callback);
  };
}

export async function signInWithEmailAndPassword(
  _authClient: AuthClient,
  email: string,
  password: string
): Promise<UserCredential> {
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.user) {
    throw friendlyAuthError(error?.message, (error as { code?: string } | null)?.code);
  }
  const user = mapSupabaseUser(data.user)!;
  setCurrentUser(user);
  return { user };
}

export async function createUserWithEmailAndPassword(
  _authClient: AuthClient,
  email: string,
  password: string
): Promise<UserCredential> {
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.user) {
    throw friendlyAuthError(error?.message, (error as { code?: string } | null)?.code);
  }
  const user = mapSupabaseUser(data.user)!;
  if (data.session) {
    setCurrentUser(user);
  }
  return { user };
}

export async function sendPasswordResetEmail(
  _authClient: AuthClient,
  email: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const redirectTo = getSafeAuthRedirectUrl();

  // Route through Zedvevo backend first so configured custom SMTP or safe error diagnostics apply
  let serverReachable = true;
  try {
    const res = await fetch('/api/auth/password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, redirectTo }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      code?: string;
    };
    if (res.ok && data.ok) {
      return;
    }
    if (res.status !== 404 || data.code === 'auth/user-not-found') {
      throw friendlyAuthError(
        data.error,
        data.code,
        'Unable to send password reset email. Check SMTP Settings in Admin -> System Operations or Supabase Dashboard.'
      );
    }
  } catch (err) {
    if (err instanceof Error && !/failed to fetch|networkerror/i.test(err.message)) {
      throw err;
    }
    serverReachable = false;
  }

  if (serverReachable) return;

  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const { error } = await client.auth.resetPasswordForEmail(
    cleanEmail,
    redirectTo ? { redirectTo } : undefined
  );
  if (error) {
    const rawMsg =
      typeof error.message === 'string' && error.message.trim() && error.message.trim() !== '{}'
        ? error.message
        : '{}';
    throw friendlyAuthError(
      rawMsg,
      (error as { code?: string }).code,
      'Unable to send password reset email. Check SMTP Settings in Supabase Dashboard -> Authentication.'
    );
  }
}

export async function completePasswordRecovery(newPassword: string): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  if (!newPassword || newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  const { data, error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    throw friendlyAuthError(
      error.message,
      (error as { code?: string }).code,
      'Unable to update your password. Please request a new reset link and try again.'
    );
  }
  pendingPasswordRecovery = false;
  clearRecoveryUrlParams();
  if (data?.user) {
    setCurrentUser(mapSupabaseUser(data.user));
  }
}

export async function updateProfile(
  user: User,
  updates: { displayName?: string; photoURL?: string }
): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) return;
  const metaUpdates: Record<string, string> = {};
  if (typeof updates.displayName === 'string') metaUpdates.full_name = updates.displayName;
  if (typeof updates.photoURL === 'string') metaUpdates.avatar_url = updates.photoURL;
  if (Object.keys(metaUpdates).length === 0) return;
  const { data, error } = await client.auth.updateUser({ data: metaUpdates });
  if (error) {
    throw friendlyAuthError(error.message, (error as { code?: string }).code);
  }
  if (data.user && auth.currentUser?.uid === user.uid) {
    setCurrentUser(mapSupabaseUser(data.user));
  }
}

export async function updatePassword(_user: User, newPassword: string): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    throw friendlyAuthError(
      error.message,
      (error as { code?: string }).code,
      'Unable to update your password. Please try again.'
    );
  }
}

export async function verifyBeforeUpdateEmail(_user: User, newEmail: string): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const { error } = await client.auth.updateUser({ email: newEmail.trim().toLowerCase() });
  if (error) {
    throw friendlyAuthError(error.message, (error as { code?: string }).code);
  }
}

export class GoogleAuthProvider {
  providerId = 'google';
  private scopes: string[] = [];
  private params: Record<string, string> = {};
  addScope(scope: string): this {
    this.scopes.push(scope);
    return this;
  }
  setCustomParameters(params: Record<string, string>): this {
    this.params = { ...this.params, ...params };
    return this;
  }
  static credentialFromResult(_result: unknown): { accessToken?: string; idToken?: string } | null {
    return null;
  }
}

export class EmailAuthProvider {
  static credential(email: string, password: string) {
    return { providerId: 'email', email: email.trim().toLowerCase(), password };
  }
}

export async function reauthenticateWithCredential(
  _user: User,
  credential: { email?: string; password?: string }
): Promise<UserCredential> {
  if (!credential?.email || !credential?.password) {
    throw new Error('Please enter your email and current password to confirm.');
  }
  return signInWithEmailAndPassword(auth, credential.email, credential.password);
}

export async function linkWithCredential(
  user: User,
  credential: { email?: string; password?: string }
): Promise<UserCredential> {
  if (!credential?.password) {
    throw new Error('Please enter a password to link with your account.');
  }
  await updatePassword(user, credential.password);
  return { user };
}

export async function signInWithPopup(
  _authClient: AuthClient,
  _provider: GoogleAuthProvider
): Promise<UserCredential> {
  const cfg = getSupabaseConfig();
  const client = getSupabaseAuthClient();
  if (!client || !cfg.configured) {
    throw new Error('Supabase Auth is not configured.');
  }
  const settingsRes = await fetch(`${cfg.url}/auth/v1/settings`, {
    headers: { apikey: cfg.publishableKey },
  }).catch(() => null);
  if (settingsRes?.ok) {
    const settings = (await settingsRes.json().catch(() => null)) as {
      external?: Record<string, boolean>;
    } | null;
    if (settings?.external && settings.external.google !== true) {
      throw new Error(
        'Google sign-in is not yet enabled in Supabase Auth. Please sign in with Email & Password, or enable Google in Supabase Dashboard → Authentication → Providers.'
      );
    }
  }
  const redirectTo = getSafeAuthRedirectUrl();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    throw friendlyAuthError(error.message);
  }
  if (data?.url && typeof window !== 'undefined') {
    let safeOAuthUrl: URL;
    try {
      safeOAuthUrl = new URL(data.url);
    } catch {
      throw new Error('Google sign-in returned an invalid authorization URL.');
    }
    const host = safeOAuthUrl.hostname.toLowerCase();
    const isAllowedOAuthHost =
      safeOAuthUrl.protocol === 'https:' &&
      (host === 'accounts.google.com' || host.endsWith('.supabase.co'));
    if (!isAllowedOAuthHost) {
      throw new Error('Google sign-in authorization host was rejected.');
    }
    try {
      const hasVerifier = window.localStorage?.getItem(`${SUPABASE_AUTH_STORAGE_KEY}-code-verifier`);
      if (!hasVerifier && safeOAuthUrl.searchParams.has('code_challenge')) {
        throw new Error('Your browser blocked login storage (cookies/localStorage). Please allow site storage or exit private mode, then try Google Sign-In again.');
      }
    } catch (storageErr) {
      if (storageErr instanceof Error && storageErr.message.includes('blocked login storage')) {
        throw storageErr;
      }
    }
    window.location.assign(safeOAuthUrl.toString());
  }
  return { user: (auth.currentUser || { uid: 'oauth-pending', email: '' }) as User };
}

export async function signInWithGoogle(): Promise<UserCredential> {
  const provider = new GoogleAuthProvider();
  return signInWithPopup(auth, provider);
}

export async function signOut(_authClient?: AuthClient): Promise<void> {
  explicitSignOutInProgress = true;
  const client = getSupabaseAuthClient();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem('zedvevo_pending_reg');
      window.localStorage.removeItem('zedvevo_pending_oauth_reg');
    } catch {
      // Ignore storage errors
    }
  }
  setCurrentUser(null);
  try {
    if (client) {
      await client.auth.signOut().catch(() => {});
    }
  } finally {
    explicitSignOutInProgress = false;
  }
}

// Diagnostic logging helpers (Supabase-only, zero Firebase dependency)
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  timestamp?: string;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let isAdminDiagnosticMode = false;
const adminDiagnosticLogs: FirestoreErrorInfo[] = [];

export function setFirebaseAdminDiagnosticMode(enabled: boolean): void {
  isAdminDiagnosticMode = Boolean(enabled);
}

export function getIsAdminDiagnosticMode(): boolean {
  return isAdminDiagnosticMode;
}

export function getAdminFirebaseLogs(): FirestoreErrorInfo[] {
  return [...adminDiagnosticLogs];
}

export function clearAdminFirebaseLogs(): void {
  adminDiagnosticLogs.length = 0;
}

function buildErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    timestamp: new Date().toISOString(),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
}

export function recordAdminFirebaseError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildErrorInfo(error, operationType, path);
  adminDiagnosticLogs.unshift(errInfo);
  if (adminDiagnosticLogs.length > 50) {
    adminDiagnosticLogs.length = 50;
  }
  if (isAdminDiagnosticMode) {
    console.error('Admin Diagnostic:', JSON.stringify(errInfo));
  }
  return errInfo;
}

export function reportFirestoreListenerError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  recordAdminFirebaseError(error, operationType, path);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = recordAdminFirebaseError(error, operationType, path);
  if (isAdminDiagnosticMode) {
    throw new Error(JSON.stringify(errInfo));
  }
  throw new Error('Unable to save changes right now. Please try again.');
}
