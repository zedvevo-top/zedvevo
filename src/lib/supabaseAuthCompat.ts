import type { Session, User as SupabaseUser } from '@supabase/supabase-js';
import {
  getSupabaseAccessToken,
  getSupabaseAuthClient,
  getSupabaseConfig,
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
let authSubscriptionReady = false;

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

function ensureAuthSubscription(): void {
  if (authSubscriptionReady) return;
  const client = getSupabaseAuthClient();
  if (!client) return;
  authSubscriptionReady = true;
  client.auth.onAuthStateChange((_event, session: Session | null) => {
    setCurrentUser(mapSupabaseUser(session?.user));
  });
}

let authReadyPromise: Promise<void> | null = null;

function ensureAuthReady(): Promise<void> {
  if (authReadyPromise) return authReadyPromise;
  const client = getSupabaseAuthClient();
  if (!client) {
    authReadyPromise = Promise.resolve();
    return authReadyPromise;
  }
  authReadyPromise = client.auth
    .getSession()
    .then(({ data }) => {
      auth.currentUser = mapSupabaseUser(data?.session?.user);
    })
    .catch(() => {
      auth.currentUser = null;
    });
  return authReadyPromise;
}

export const auth: AuthClient = {
  currentUser: null,
  signOut: async () => {
    await signOut();
  },
  authStateReady: () => ensureAuthReady(),
};

function friendlyAuthError(raw?: string): Error {
  const msg = (raw || '').trim();
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials') || lower.includes('invalid credentials')) {
    return new Error(
      'Invalid email or password. If you previously signed in with Google or before the Supabase migration, tap "Set / Reset Email Password" or create an account.'
    );
  }
  if (lower.includes('email not confirmed')) {
    return new Error('Please confirm your email address using the link sent to your inbox, then sign in.');
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return new Error('An account with this email already exists. Please sign in or reset your password.');
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return new Error('Too many attempts. Please wait a minute and try again.');
  }
  if (lower.includes('unsupported provider') || lower.includes('provider is not enabled')) {
    return new Error(
      'Google sign-in is not yet enabled in Supabase Auth. Please sign in with Email & Password, or enable Google in Supabase Dashboard → Authentication → Providers.'
    );
  }
  return new Error(msg || 'Authentication failed. Please try again.');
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
  void client.auth
    .getSession()
    .then(({ data }) => {
      if (!active) return;
      const mapped = mapSupabaseUser(data?.session?.user);
      auth.currentUser = mapped;
      callback(mapped);
    })
    .catch(() => {
      if (!active) return;
      auth.currentUser = null;
      callback(null);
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
    throw friendlyAuthError(error?.message);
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
    throw friendlyAuthError(error?.message);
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
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;
  const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo,
  });
  if (error) {
    throw friendlyAuthError(error.message);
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
    throw friendlyAuthError(error.message);
  }
  if (data.user && auth.currentUser?.uid === user.uid) {
    setCurrentUser(mapSupabaseUser(data.user));
  }
}

export async function updatePassword(_user: User, newPassword: string): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw friendlyAuthError(error.message);
}

export async function verifyBeforeUpdateEmail(_user: User, newEmail: string): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) throw new Error('Supabase Auth is not configured.');
  const { error } = await client.auth.updateUser({ email: newEmail.trim().toLowerCase() });
  if (error) throw friendlyAuthError(error.message);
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
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) {
    throw friendlyAuthError(error.message);
  }
  throw new Error('Redirecting to Google sign-in...');
}

export async function signOut(_authClient?: AuthClient): Promise<void> {
  const client = getSupabaseAuthClient();
  setCurrentUser(null);
  if (client) {
    await client.auth.signOut().catch(() => {});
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
