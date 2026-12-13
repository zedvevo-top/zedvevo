import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile as updateFirebaseProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { auth, googleProvider } from '@/lib/firebase';
import { isAdminEmail } from '@/lib/authHelpers';
import { fbGetProfile, fbUpsertProfile } from '@/lib/firebaseDb';
import { clearStaleAuthStorage, isConfigured, supabase } from '@/lib/supabase';
import { ensureAdminDocForCurrentUser, isFirestoreSeeded, migrateAllDataToFirebase } from '@/services/firebaseMigration';
import { autoActivateAllSuccessfulArtistPlans } from '@/services/lipila';
import { useAuthStore } from '@/store/authStore';
import type { Profile } from '@/types/index';

export interface AppUser {
  id: string;
  email?: string;
  displayName?: string | null;
  photoURL?: string | null;
  provider?: 'firebase' | 'supabase';
}

function fromSupabaseUser(u: SupabaseUser): AppUser {
  return {
    id: u.id,
    email: u.email,
    provider: 'supabase',
  };
}

function fromFirebaseUser(u: FirebaseUser): AppUser {
  return {
    id: u.uid,
    email: u.email ?? undefined,
    displayName: u.displayName,
    photoURL: u.photoURL,
    provider: 'firebase',
  };
}

function isRefreshTokenErr(err: any): boolean {
  if (!err) return false;
  const msg = typeof err === 'string' ? err : `${err.message || ''} ${err.error_description || ''} ${err.name || ''} ${err.code || ''} ${JSON.stringify(err)}`;
  const lower = msg.toLowerCase();
  return lower.includes('refresh token') || lower.includes('not found') || lower.includes('invalid_grant');
}

export async function getFirebaseOrProvisionProfile(fbUser: FirebaseUser): Promise<Profile | null> {
  const email = fbUser.email || '';
  const isOwner = isAdminEmail(email) && fbUser.emailVerified;

  if (isOwner) {
    await ensureAdminDocForCurrentUser();
  }

  let existing: Profile | null = null;
  try {
    existing = await fbGetProfile(fbUser.uid);
  } catch {
    // ignore read error if doc does not exist yet
  }

  const now = new Date().toISOString();
  const resolvedRole = isOwner ? 'super_admin' : (existing?.role || 'user');
  const resolvedUsername =
    existing?.username ||
    (email ? email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_') : `user_${fbUser.uid.slice(0, 6)}`);
  const resolvedDisplayName =
    existing?.display_name ||
    fbUser.displayName ||
    (isOwner ? 'ZedVevo Admin' : (email ? email.split('@')[0] : 'User'));
  const resolvedAvatarUrl = existing?.avatar_url || fbUser.photoURL || undefined;
  const resolvedIsArtist = isOwner ? true : Boolean(existing?.is_artist ?? false);
  const resolvedUploadAccess = isOwner ? 'active' : (existing?.upload_access || 'inactive');

  const prof: Profile = {
    id: fbUser.uid,
    email: email || existing?.email,
    phone: existing?.phone,
    username: resolvedUsername,
    display_name: resolvedDisplayName,
    avatar_url: resolvedAvatarUrl,
    bio: existing?.bio,
    role: resolvedRole,
    is_artist: resolvedIsArtist,
    upload_access: resolvedUploadAccess,
    created_at: existing?.created_at || now,
    updated_at: existing?.updated_at || now,
  };

  // Only write to Firestore when creating a new profile, upgrading an admin, or filling missing identity info
  const needsWrite =
    !existing ||
    (isOwner && (existing.role !== 'super_admin' || !existing.is_artist || existing.upload_access !== 'active')) ||
    (!existing.display_name && Boolean(fbUser.displayName)) ||
    (!existing.avatar_url && Boolean(fbUser.photoURL));

  if (needsWrite) {
    try {
      if (!existing) {
        await fbUpsertProfile(prof);
      } else {
        const patch: Partial<Profile> & { id: string } = { id: fbUser.uid };
        if (!existing.display_name && fbUser.displayName) patch.display_name = fbUser.displayName;
        if (!existing.avatar_url && fbUser.photoURL) patch.avatar_url = fbUser.photoURL;
        if (isOwner) {
          patch.email = email || existing.email;
          patch.role = 'super_admin';
          patch.is_artist = true;
          patch.upload_access = 'active';
        }
        await fbUpsertProfile(patch);
      }
    } catch (err) {
      console.warn('[Auth] Could not upsert Firestore profile:', err);
    }
  }

  try {
    localStorage.setItem('zed_current_profile', JSON.stringify(prof));
  } catch { /* ignore */ }
  useAuthStore.getState().setUser(prof as any);

  return prof;
}

export async function getProfile(userId: string): Promise<Profile | null> {
  // Check Firebase current user first
  if (auth.currentUser && auth.currentUser.uid === userId) {
    return getFirebaseOrProvisionProfile(auth.currentUser);
  }

  let { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    if (error.code === 'PGRST303' || error.message?.includes('JWT issued at future')) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const retry = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (!retry.error) {
        data = retry.data;
      }
    } else {
      console.warn('Failed to fetch profile:', error.message || error);
    }
  }

  if (!data && userId) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const email = authData?.user?.email || '';
      const isOwner = isAdminEmail(email);
      const initialProfile = {
        id: userId,
        email: email || undefined,
        username: email ? email.split('@')[0] : `user_${userId.slice(0, 6)}`,
        display_name: isOwner ? 'ZedVevo Admin' : (email ? email.split('@')[0] : 'User'),
        role: isOwner ? 'super_admin' : 'user',
        is_artist: isOwner,
        upload_access: isOwner ? 'active' : 'none',
      };
      const { data: inserted } = await supabase
        .from('profiles')
        .upsert(initialProfile)
        .select('*')
        .maybeSingle();
      if (inserted) {
        data = inserted;
      }
    } catch {
      // Ignore provision failure
    }
  }

  if (data) {
    const isOwnerEmail = isAdminEmail(data.email) || (data.username && data.username.toLowerCase() === 'topkuchalo');
    if (isOwnerEmail && data.role !== 'super_admin') {
      data.role = 'super_admin';
      data.is_artist = true;
      data.upload_access = 'active';
      try {
        await supabase.from('profiles').update({ role: 'super_admin', is_artist: true, upload_access: 'active' }).eq('id', userId);
      } catch {
        // ignore update fallback error
      }
    } else if (data.role === 'super_admin' || data.role === 'admin') {
      data.is_artist = true;
    }
    try {
      localStorage.setItem('zed_current_profile', JSON.stringify(data));
    } catch { /* ignore */ }
    useAuthStore.getState().setUser(data as any);
  }

  return data;
}

interface AuthContextType {
  user: AppUser | null;
  firebaseUser: FirebaseUser | null;
  profile: Profile | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, username: string, displayName?: string) => Promise<void>;
  /** @deprecated kept for any remaining callers — maps to signInWithEmail */
  signInWithUsername: (usernameOrEmail: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const noop = async () => {};

const AuthContext = createContext<AuthContextType>({
  user: null,
  firebaseUser: null,
  profile: null,
  loading: true,
  signInWithGoogle: noop,
  signInWithEmail: noop,
  signUpWithEmail: noop,
  signInWithUsername: noop,
  signOut: noop,
  refreshProfile: noop,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(() => {
    try {
      const raw = localStorage.getItem('zed_current_profile');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const autoMigratedRef = useRef(false);

  const updateProfileState = (prof: Profile | null) => {
    setProfile(prof);
    try {
      if (prof) {
        localStorage.setItem('zed_current_profile', JSON.stringify(prof));
      } else {
        localStorage.removeItem('zed_current_profile');
      }
    } catch { /* ignore */ }
  };

  const refreshProfile = async () => {
    if (firebaseUser) {
      const prof = await getFirebaseOrProvisionProfile(firebaseUser);
      updateProfileState(prof);
      return;
    }
    if (!user) { updateProfileState(null); return; }
    const profileData = await getProfile(user.id);
    updateProfileState(profileData);
  };

  const initialLoadRef = useRef(true);

  useEffect(() => {
    const safetyTimeout = setTimeout(() => {
      setLoading(false);
      initialLoadRef.current = false;
    }, 1200);

    // 1. Firebase Auth listener (Google Sign-In)
    const unsubFirebase = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        setUser(fromFirebaseUser(fbUser));
        const prof = await getFirebaseOrProvisionProfile(fbUser);
        updateProfileState(prof);
        setLoading(false);

        // If owner signs in via Google and legacy Supabase is configured, ensure Firestore is seeded
        if (isConfigured && isAdminEmail(fbUser.email) && fbUser.emailVerified && !autoMigratedRef.current) {
          autoMigratedRef.current = true;
          try {
            const seeded = await isFirestoreSeeded();
            if (!seeded) {
              toast.info('Populating Firebase Firestore with all music, users, and data...');
              const res = await migrateAllDataToFirebase();
              toast.success(`Firebase database ready! Synced ${res.totalWritten} records (music, users, awards & settings).`);
            }
          } catch (err) {
            console.warn('[FirebaseMigration] Auto-seed notice:', err);
          }
        }
      } else {
        setUser((prev) => {
          if (prev?.provider === 'firebase') {
            updateProfileState(null);
            useAuthStore.getState().setUser(null);
            return null;
          }
          return prev;
        });
        if (!isConfigured) {
          clearTimeout(safetyTimeout);
          setLoading(false);
          initialLoadRef.current = false;
        }
      }
    });

    if (!isConfigured) {
      return () => {
        clearTimeout(safetyTimeout);
        unsubFirebase();
      };
    }

    // 2. Supabase legacy session restore (fallback if not signed into Firebase)
    supabase.auth.getSession()
      .then(({ data: { session }, error }) => {
        if (auth.currentUser) return; // Firebase session takes precedence
        if (error) {
          if (isRefreshTokenErr(error)) {
            clearStaleAuthStorage();
            supabase.auth.signOut().catch(() => {});
          }
          setUser(null);
          updateProfileState(null);
          return;
        }
        if (session?.user) {
          setUser(fromSupabaseUser(session.user));
          getProfile(session.user.id).then(updateProfileState);
          autoActivateAllSuccessfulArtistPlans(session.user.id).catch(() => {});
        } else if (!auth.currentUser) {
          setUser(null);
          updateProfileState(null);
        }
      })
      .catch(error => {
        if (isRefreshTokenErr(error)) {
          clearStaleAuthStorage();
          supabase.auth.signOut().catch(() => {});
        } else if (error?.message && !error.message.includes('Failed to fetch') && !error.message.includes('NetworkError') && !error.message.includes('network')) {
          toast.error(`Session notice: ${error.message}`);
        }
      })
      .finally(() => {
        clearTimeout(safetyTimeout);
        setLoading(false);
        setTimeout(() => {
          initialLoadRef.current = false;
        }, 800);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (auth.currentUser) return; // Firebase session active
      if (session?.user) {
        setUser(fromSupabaseUser(session.user));
        getProfile(session.user.id).then((prof) => {
          updateProfileState(prof);
          if (event === 'SIGNED_IN' && !initialLoadRef.current) {
            toast.success(`Welcome back, ${prof?.display_name || session.user.email}!`);
          }
        });
        autoActivateAllSuccessfulArtistPlans(session.user.id).catch(() => {});
      } else {
        setUser(null);
        updateProfileState(null);
        useAuthStore.getState().setUser(null);
        if (event === 'SIGNED_OUT' && !initialLoadRef.current) {
          toast.info('You have logged out successfully.');
        } else if (event === 'USER_UPDATED' && !session && !initialLoadRef.current) {
          toast.warning('Your login session expired. Please log in again.');
        }
      }
    });

    return () => {
      unsubFirebase();
      subscription.unsubscribe();
    };
  }, []);

  // Realtime profile synchronization for Supabase sessions
  useEffect(() => {
    if (!isConfigured || !user?.id || user.provider === 'firebase') return;
    const channelId = `auth_profile_sync_${user.id}_${Math.random().toString(36).slice(2, 9)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        () => {
          getProfile(user.id).then(setProfile);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, user?.provider]);

  const signInWithGoogle = async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        setFirebaseUser(result.user);
        setUser(fromFirebaseUser(result.user));
        const prof = await getFirebaseOrProvisionProfile(result.user);
        updateProfileState(prof);
        toast.success(`Signed in with Google as ${prof?.display_name || result.user.email}`);
      }
    } catch (err: any) {
      const code = err?.code || '';
      const msg = err?.message || '';
      if (code === 'auth/popup-blocked') {
        throw new Error('Sign-in popup was blocked by your browser. Please allow popups for this site and try again.');
      }
      if (code === 'auth/unauthorized-domain') {
        throw new Error('This domain is not yet authorized in Firebase Authentication > Settings > Authorized domains.');
      }
      if (msg.includes('redirect_uri_mismatch')) {
        throw new Error('OAuth redirect URI mismatch: ensure https://zedvevo.xyz/__/auth/handler is added in Google Cloud OAuth Client Authorized redirect URIs.');
      }
      throw err;
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      if (cred.user) {
        setFirebaseUser(cred.user);
        setUser(fromFirebaseUser(cred.user));
        const prof = await getFirebaseOrProvisionProfile(cred.user);
        updateProfileState(prof);
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/operation-not-allowed') {
        throw new Error('Email/password sign-in is not enabled in Firebase Console. Please sign in with Google or enable Email/Password provider in the Firebase Console.');
      } else if (
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential'
      ) {
        throw new Error('Invalid email or password. Please check your credentials or create an account.');
      } else if (code === 'auth/too-many-requests') {
        throw new Error('Too many failed login attempts. Please wait 60 seconds and try again.');
      } else if (code === 'auth/invalid-email') {
        throw new Error('Please enter a valid email address.');
      }
      throw new Error(err?.message || 'Login failed. Please check your email and password.');
    }
  };

  const signUpWithEmail = async (
    email: string,
    password: string,
    username: string,
    displayName?: string,
  ) => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      if (cred.user) {
        if (displayName || username) {
          try {
            await updateFirebaseProfile(cred.user, {
              displayName: displayName || username,
            });
          } catch {
            // ignore non-critical display name update error
          }
        }
        setFirebaseUser(cred.user);
        setUser(fromFirebaseUser(cred.user));
        const prof = await getFirebaseOrProvisionProfile(cred.user);
        updateProfileState(prof);
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/operation-not-allowed') {
        throw new Error('Email registration is not enabled in Firebase Console. Please sign in with Google or enable Email/Password provider in the Firebase Console.');
      } else if (code === 'auth/email-already-in-use') {
        throw new Error('An account with this email already exists. Please sign in instead.');
      } else if (code === 'auth/weak-password') {
        throw new Error('Password is too weak. Please use at least 6 characters.');
      } else if (code === 'auth/invalid-email') {
        throw new Error('Please enter a valid email address.');
      }
      throw new Error(err?.message || 'Registration failed. Please try again.');
    }
  };

  const signInWithUsername = async (usernameOrEmail: string, password: string) => {
    const email = usernameOrEmail.includes('@')
      ? usernameOrEmail.trim().toLowerCase()
      : `${usernameOrEmail.toLowerCase()}@zedvevo.app`;
    return signInWithEmail(email, password);
  };

  const signOut = async () => {
    await Promise.allSettled([
      firebaseSignOut(auth),
      supabase.auth.signOut(),
    ]);
    setFirebaseUser(null);
    setUser(null);
    updateProfileState(null);
    useAuthStore.getState().setUser(null);
  };

  return (
    <AuthContext.Provider value={{
      user,
      firebaseUser,
      profile,
      loading,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signInWithUsername,
      signOut,
      refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
