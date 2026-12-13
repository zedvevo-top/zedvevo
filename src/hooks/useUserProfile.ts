import { useState, useEffect, useCallback } from 'react';
import { supabase, type Profile } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { formatAvatarUrl } from '@/components/ui/avatar';
import { KNOWN_USER_PHOTOS, getAllProfiles } from '@/lib/api';
import { auth } from '@/lib/firebase';
import { isAdminEmail } from '@/lib/authHelpers';
import { fbGetProfile, fbUpsertProfile } from '@/lib/firebaseDb';

/**
 * Resolves avatar URL for a profile, string URL, or known user.
 */
export function resolveUserAvatarUrl(user?: Partial<Profile> | string | null): string {
  if (!user) return '';
  if (typeof user === 'string') {
    return formatAvatarUrl(user);
  }
  const userId = user.id;
  if (userId && (KNOWN_USER_PHOTOS as Record<string, { avatar: string }>)?.[userId]?.avatar) {
    return (KNOWN_USER_PHOTOS as Record<string, { avatar: string }>)[userId].avatar;
  }
  if (user.avatar_url) {
    return formatAvatarUrl(user.avatar_url);
  }
  return '';
}

function buildFallbackProfile(authUser: NonNullable<ReturnType<typeof useAuth>['user']>): Profile {
  const meta = (authUser as unknown as { user_metadata?: Record<string, string | undefined> }).user_metadata || {};
  return {
    id: authUser.id,
    email: authUser.email || '',
    username: meta.username || authUser.email?.split('@')[0] || 'user',
    display_name: authUser.displayName || meta.display_name || meta.full_name || authUser.email?.split('@')[0] || 'User',
    avatar_url: authUser.photoURL || meta.avatar_url || meta.picture || meta.photo_url || null,
    role: isAdminEmail(authUser.email) ? 'super_admin' : 'user',
    is_artist: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export function useUserProfile(targetUserId?: string | null) {
  const { user: authUser, profile: authProfile, refreshProfile: authRefreshProfile } = useAuth();
  const userId = targetUserId || authUser?.id;

  const [profile, setProfile] = useState<Profile | null>(() => {
    if (!targetUserId || targetUserId === authUser?.id) {
      return authProfile || null;
    }
    return null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(!profile && !!userId);
  const [error, setError] = useState<string | null>(null);

  const fetchProfile = useCallback(async () => {
    if (!userId) {
      setProfile(null);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);

      const fbUser = auth.currentUser;
      const canReadPrivateFb = Boolean(
        fbUser && (fbUser.uid === userId || (isAdminEmail(fbUser.email) && fbUser.emailVerified))
      );

      let data: Profile | null = null;
      if (canReadPrivateFb) {
        data = await fbGetProfile(userId).catch(() => null);
      }

      if (!data) {
        const { data: sbData, error: fetchErr } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();

        if (fetchErr && !canReadPrivateFb) {
          throw fetchErr;
        }
        data = (sbData as Profile | null) || null;
      }

      if (data) {
        if (data.avatar_url && !data.avatar_url.startsWith('http') && !data.avatar_url.startsWith('data:') && !data.avatar_url.startsWith('blob:')) {
          const { data: pub } = supabase.storage.from('avatars').getPublicUrl(data.avatar_url);
          data.avatar_url = pub.publicUrl;
        }
        setProfile(data);
        setError(null);
      } else if (authUser && userId === authUser.id) {
        setProfile(buildFallbackProfile(authUser));
      } else {
        setProfile(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch profile');
      if (authProfile) {
        setProfile(authProfile);
      } else if (authUser && userId === authUser.id) {
        setProfile(buildFallbackProfile(authUser));
      }
    } finally {
      setIsLoading(false);
    }
  }, [userId, authUser, authProfile]);

  const updateProfile = useCallback(async (updates: Partial<Profile>) => {
    if (!userId) return null;
    try {
      const now = new Date().toISOString();
      if (auth.currentUser) {
        await fbUpsertProfile({
          ...updates,
          id: userId,
        });
        try {
          await supabase
            .from('profiles')
            .update({ ...updates, updated_at: now })
            .eq('id', userId);
        } catch { /* best-effort */ }

        const fbUpdated = await fbGetProfile(userId).catch(() => null);
        const merged = (fbUpdated || { ...(profile || {}), ...updates, id: userId, updated_at: now }) as Profile;
        if (merged.avatar_url && !merged.avatar_url.startsWith('http') && !merged.avatar_url.startsWith('data:') && !merged.avatar_url.startsWith('blob:')) {
          const { data: pub } = supabase.storage.from('avatars').getPublicUrl(merged.avatar_url);
          merged.avatar_url = pub.publicUrl;
        }
        setProfile(merged);
        if (authRefreshProfile && (!targetUserId || targetUserId === authUser?.id)) {
          await authRefreshProfile();
        }
        return merged;
      }

      const { data, error: updateErr } = await supabase
        .from('profiles')
        .update({
          ...updates,
          updated_at: now,
        })
        .eq('id', userId)
        .select()
        .single();

      if (updateErr) throw updateErr;

      const updated = data as Profile;
      if (updated.avatar_url && !updated.avatar_url.startsWith('http') && !updated.avatar_url.startsWith('data:') && !updated.avatar_url.startsWith('blob:')) {
        const { data: pub } = supabase.storage.from('avatars').getPublicUrl(updated.avatar_url);
        updated.avatar_url = pub.publicUrl;
      }
      setProfile(updated);
      if (authRefreshProfile && (!targetUserId || targetUserId === authUser?.id)) {
        await authRefreshProfile();
      }
      return updated;
    } catch (err: any) {
      console.error('Error updating profile:', err);
      throw err;
    }
  }, [userId, authUser, targetUserId, authRefreshProfile, profile]);

  useEffect(() => {
    if (targetUserId && targetUserId !== authUser?.id) {
      fetchProfile();
    } else if (authProfile) {
      setProfile(authProfile);
      setIsLoading(false);
    } else {
      fetchProfile();
    }
  }, [userId, targetUserId, authProfile, fetchProfile]);

  useEffect(() => {
    if (!userId || authUser?.provider === 'firebase') return;

    const channelId = `profile_sync_${userId}_${Math.random().toString(36).slice(2, 9)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        (payload) => {
          if (payload.new) {
            const updated = payload.new as Profile;
            if (updated.avatar_url && !updated.avatar_url.startsWith('http') && !updated.avatar_url.startsWith('data:') && !updated.avatar_url.startsWith('blob:')) {
              const { data: pub } = supabase.storage.from('avatars').getPublicUrl(updated.avatar_url);
              updated.avatar_url = pub.publicUrl;
            }
            setProfile(updated);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, authUser?.provider]);

  const avatarUrl = resolveUserAvatarUrl(profile);
  const displayName = profile?.display_name || profile?.username || authUser?.email?.split('@')[0] || '';

  return {
    profile,
    avatarUrl,
    displayName,
    isLoading,
    loading: isLoading,
    error,
    refreshProfile: fetchProfile,
    updateProfile,
  };
}

export function useAllUserProfiles() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchProfiles = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getAllProfiles();

      const formatted = (data || []).map((p: Profile) => {
        let avatar = p.avatar_url;
        if (avatar && !avatar.startsWith('http') && !avatar.startsWith('data:') && !avatar.startsWith('blob:')) {
          const { data: pub } = supabase.storage.from('avatars').getPublicUrl(avatar);
          avatar = pub.publicUrl;
        }
        return {
          ...p,
          avatar_url: avatar,
        };
      });

      setProfiles(formatted);
      setError(null);
    } catch (err: any) {
      console.error('Error fetching all profiles:', err);
      setError(err?.message || 'Failed to fetch profiles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfiles();
  }, [fetchProfiles]);

  return {
    profiles,
    setProfiles,
    loading,
    error,
    refreshProfiles: fetchProfiles,
  };
}

export function useProfilesMap(userIds: string[]) {
  const [profilesMap, setProfilesMap] = useState<Record<string, Profile>>({});
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!userIds || userIds.length === 0) return;
    const uniqueIds = Array.from(new Set(userIds)).filter(Boolean);
    if (uniqueIds.length === 0) return;

    async function fetchBatch() {
      setIsLoading(true);
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .in('id', uniqueIds);

        if (!error && data) {
          const map: Record<string, Profile> = {};
          data.forEach((p: Profile) => {
            if (p.avatar_url && !p.avatar_url.startsWith('http') && !p.avatar_url.startsWith('data:')) {
              const { data: pub } = supabase.storage.from('avatars').getPublicUrl(p.avatar_url);
              p.avatar_url = pub.publicUrl;
            }
            map[p.id] = p;
          });
          setProfilesMap(map);
        }
      } finally {
        setIsLoading(false);
      }
    }

    fetchBatch();
  }, [userIds.join(',')]);

  return { profilesMap, isLoading };
}
