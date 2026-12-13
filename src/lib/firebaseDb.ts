import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, sanitizeId, stripUndefined, truncateStr } from '@/lib/firebase';
import { isAdminEmail } from '@/lib/authHelpers';
import type {
  Artist,
  Award,
  AwardCategory,
  Download,
  HeroBanner,
  Nominee,
  Notification,
  Payment,
  Profile,
  Song,
  Sponsor,
  UploadPlan,
  UserSubscription,
  Video,
  Vote,
  WeeklyTrending,
  WinnerOfMonth,
} from '@/types/index';

export function isAdminSession(): boolean {
  return (
    isAdminEmail(auth.currentUser?.email) &&
    auth.currentUser?.emailVerified === true
  );
}

function sortByDateDesc<T extends { created_at?: string; downloaded_at?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = new Date(a.created_at || a.downloaded_at || 0).getTime();
    const dbTime = new Date(b.created_at || b.downloaded_at || 0).getTime();
    return dbTime - da;
  });
}

// ============================================================
// SONGS
// ============================================================
export async function fbGetSongs(opts: { status?: string; limit?: number; userId?: string } = {}): Promise<Song[]> {
  const path = 'songs';
  try {
    const admin = isAdminSession();
    const isSelf = Boolean(opts.userId && auth.currentUser?.uid && opts.userId === auth.currentUser.uid);
    const maxFetch = Math.min(Math.max(opts.limit ?? 100, 1), 250);
    let qRef;
    if (opts.userId) {
      qRef = (admin || isSelf)
        ? query(collection(db, path), where('user_id', '==', opts.userId), limit(maxFetch))
        : query(collection(db, path), where('user_id', '==', opts.userId), where('status', '==', 'approved'), limit(maxFetch));
    } else if (opts.status && (opts.status === 'approved' || admin)) {
      qRef = query(collection(db, path), where('status', '==', opts.status), limit(maxFetch));
    } else if (!admin) {
      qRef = query(collection(db, path), where('status', '==', 'approved'), limit(maxFetch));
    } else {
      qRef = query(collection(db, path), limit(maxFetch));
    }

    const snap = await getDocs(qRef);
    let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Song);
    if (opts.status && opts.userId) {
      rows = rows.filter((r) => r.status === opts.status);
    }
    rows = sortByDateDesc(rows);
    return opts.limit ? rows.slice(0, opts.limit) : rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetSongById(id: string): Promise<Song | null> {
  const cleanId = sanitizeId(id);
  const path = `songs/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'songs', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Song) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbCreateSong(payload: Partial<Song>): Promise<string> {
  const id = sanitizeId(payload.id || `song_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `songs/${id}`;
  try {
    const now = new Date().toISOString();
    const admin = isAdminSession();
    const resolvedUserId = admin
      ? sanitizeId(payload.user_id || auth.currentUser?.uid || 'system')
      : sanitizeId(auth.currentUser?.uid || payload.user_id || 'system');

    const docData = stripUndefined({
      id,
      user_id: resolvedUserId,
      artist_id: payload.artist_id ? sanitizeId(payload.artist_id) : null,
      title: truncateStr(payload.title || 'Untitled', 200) || 'Untitled',
      artist_name: truncateStr(payload.artist_name || 'Artist', 200) || 'Artist',
      album: truncateStr(payload.album, 200),
      genre: truncateStr(payload.genre, 100),
      cover_url: truncateStr(payload.cover_url, 1024),
      thumbnail_url: truncateStr(payload.thumbnail_url, 1024),
      file_url: truncateStr(payload.file_url || '', 1024) || '',
      duration: payload.duration != null ? Number(payload.duration) : null,
      play_count: Number(payload.play_count ?? 0),
      like_count: Number(payload.like_count ?? 0),
      download_count: Number(payload.download_count ?? 0),
      share_count: Number(payload.share_count ?? 0),
      featured_artists: truncateStr(payload.featured_artists, 250),
      producer: truncateStr(payload.producer, 200),
      status: payload.status && admin ? payload.status : 'pending',
      is_trending: admin ? Boolean(payload.is_trending ?? false) : false,
      is_featured: admin ? Boolean(payload.is_featured ?? false) : false,
      created_at: payload.created_at || now,
      updated_at: now,
    });
    await setDoc(doc(db, 'songs', id), docData);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbUpdateSong(id: string, payload: Partial<Song>): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `songs/${cleanId}`;
  try {
    await updateDoc(doc(db, 'songs', cleanId), stripUndefined({ ...payload, updated_at: new Date().toISOString() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fbDeleteSong(id: string): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `songs/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'songs', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================
// VIDEOS
// ============================================================
export async function fbGetVideos(opts: { status?: string; limit?: number; userId?: string } = {}): Promise<Video[]> {
  const path = 'videos';
  try {
    const admin = isAdminSession();
    const isSelf = Boolean(opts.userId && auth.currentUser?.uid && opts.userId === auth.currentUser.uid);
    const maxFetch = Math.min(Math.max(opts.limit ?? 100, 1), 250);
    let qRef;
    if (opts.userId) {
      qRef = (admin || isSelf)
        ? query(collection(db, path), where('user_id', '==', opts.userId), limit(maxFetch))
        : query(collection(db, path), where('user_id', '==', opts.userId), where('status', '==', 'approved'), limit(maxFetch));
    } else if (opts.status && (opts.status === 'approved' || admin)) {
      qRef = query(collection(db, path), where('status', '==', opts.status), limit(maxFetch));
    } else if (!admin) {
      qRef = query(collection(db, path), where('status', '==', 'approved'), limit(maxFetch));
    } else {
      qRef = query(collection(db, path), limit(maxFetch));
    }

    const snap = await getDocs(qRef);
    let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Video);
    if (opts.status && opts.userId) {
      rows = rows.filter((r) => r.status === opts.status);
    }
    rows = sortByDateDesc(rows);
    return opts.limit ? rows.slice(0, opts.limit) : rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetVideoById(id: string): Promise<Video | null> {
  const cleanId = sanitizeId(id);
  const path = `videos/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'videos', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Video) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbCreateVideo(payload: Partial<Video>): Promise<string> {
  const id = sanitizeId(payload.id || `video_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `videos/${id}`;
  try {
    const now = new Date().toISOString();
    const admin = isAdminSession();
    const resolvedUserId = admin
      ? sanitizeId(payload.user_id || auth.currentUser?.uid || 'system')
      : sanitizeId(auth.currentUser?.uid || payload.user_id || 'system');

    const docData = stripUndefined({
      id,
      user_id: resolvedUserId,
      artist_id: payload.artist_id ? sanitizeId(payload.artist_id) : null,
      title: truncateStr(payload.title || 'Untitled Video', 200) || 'Untitled Video',
      artist_name: truncateStr(payload.artist_name || 'Artist', 200) || 'Artist',
      description: truncateStr(payload.description, 2000),
      genre: truncateStr(payload.genre, 100),
      thumbnail_url: truncateStr(payload.thumbnail_url, 1024),
      file_url: truncateStr(payload.file_url || '', 1024) || '',
      duration: payload.duration != null ? Number(payload.duration) : null,
      view_count: Number(payload.view_count ?? 0),
      like_count: Number(payload.like_count ?? 0),
      download_count: Number(payload.download_count ?? 0),
      share_count: Number(payload.share_count ?? 0),
      downloads_enabled: payload.downloads_enabled !== false,
      featured_artists: truncateStr(payload.featured_artists, 250),
      producer: truncateStr(payload.producer, 200),
      status: payload.status && admin ? payload.status : 'pending',
      is_trending: admin ? Boolean(payload.is_trending ?? false) : false,
      is_featured: admin ? Boolean(payload.is_featured ?? false) : false,
      youtube_url: truncateStr(payload.youtube_url, 512),
      youtube_id: truncateStr(payload.youtube_id, 64),
      is_youtube: Boolean(payload.is_youtube ?? false),
      created_at: payload.created_at || now,
      updated_at: now,
    });
    await setDoc(doc(db, 'videos', id), docData);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbUpdateVideo(id: string, payload: Partial<Video>): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `videos/${cleanId}`;
  try {
    await updateDoc(doc(db, 'videos', cleanId), stripUndefined({ ...payload, updated_at: new Date().toISOString() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fbDeleteVideo(id: string): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `videos/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'videos', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================
// ARTISTS & PROFILES
// ============================================================
export async function fbGetArtists(limitCount = 100): Promise<Artist[]> {
  const path = 'artists';
  try {
    const snap = await getDocs(query(collection(db, path), limit(limitCount)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Artist);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetArtistById(id: string): Promise<Artist | null> {
  const cleanId = sanitizeId(id);
  const path = `artists/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'artists', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Artist) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbGetArtistByUserId(userId: string): Promise<Artist | null> {
  const cleanUid = sanitizeId(userId);
  const path = 'artists';
  try {
    const snap = await getDocs(query(collection(db, path), where('user_id', '==', cleanUid), limit(1)));
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...d.data() } as Artist;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbCreateArtist(payload: Partial<Artist>): Promise<Artist> {
  const id = sanitizeId(payload.id || (payload.user_id ? `artist_${sanitizeId(payload.user_id)}` : `artist_${Date.now()}`));
  const path = `artists/${id}`;
  try {
    const now = new Date().toISOString();
    const admin = isAdminSession();
    const docData = stripUndefined({
      id,
      user_id: payload.user_id ? sanitizeId(payload.user_id) : (auth.currentUser?.uid ? sanitizeId(auth.currentUser.uid) : null),
      name: truncateStr(payload.stage_name || payload.name || 'Artist', 160) || 'Artist',
      stage_name: truncateStr(payload.stage_name || payload.name || 'Artist', 160),
      bio: truncateStr(payload.bio, 5000),
      avatar_url: truncateStr(payload.avatar_url, 1024),
      cover_url: truncateStr(payload.cover_url || payload.avatar_url, 1024),
      genre: truncateStr(payload.genre || 'Zambian Music', 100),
      is_featured: admin ? Boolean(payload.is_featured ?? false) : false,
      verified: admin ? Boolean(payload.verified ?? true) : false,
      play_count: Number(payload.play_count ?? 0),
      total_followers: Number(payload.total_followers ?? 0),
      created_at: payload.created_at || now,
    });
    await setDoc(doc(db, 'artists', id), docData, { merge: true });
    return docData as Artist;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbUpdateArtist(id: string, payload: Partial<Artist>): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `artists/${cleanId}`;
  try {
    const admin = isAdminSession();
    const raw: Record<string, any> = admin
      ? {
          name: payload.name !== undefined ? truncateStr(payload.name, 160) : undefined,
          stage_name: payload.stage_name !== undefined ? truncateStr(payload.stage_name, 160) : undefined,
          bio: payload.bio !== undefined ? truncateStr(payload.bio, 5000) : undefined,
          avatar_url: payload.avatar_url !== undefined ? truncateStr(payload.avatar_url, 1024) : undefined,
          cover_url: payload.cover_url !== undefined ? truncateStr(payload.cover_url, 1024) : undefined,
          genre: payload.genre !== undefined ? truncateStr(payload.genre, 100) : undefined,
          is_featured: payload.is_featured,
          verified: payload.verified,
          play_count: payload.play_count,
          total_followers: payload.total_followers,
        }
      : {
          name: payload.name !== undefined ? truncateStr(payload.name, 160) : undefined,
          stage_name: payload.stage_name !== undefined ? truncateStr(payload.stage_name, 160) : undefined,
          bio: payload.bio !== undefined ? truncateStr(payload.bio, 5000) : undefined,
          avatar_url: payload.avatar_url !== undefined ? truncateStr(payload.avatar_url, 1024) : undefined,
          cover_url: payload.cover_url !== undefined ? truncateStr(payload.cover_url, 1024) : undefined,
          genre: payload.genre !== undefined ? truncateStr(payload.genre, 100) : undefined,
        };
    const updates = stripUndefined(raw);
    if (Object.keys(updates).length === 0) return;
    await updateDoc(doc(db, 'artists', cleanId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fbDeleteArtist(id: string): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `artists/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'artists', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fbGetAllProfiles(limitCount = 200): Promise<Profile[]> {
  const path = 'profiles';
  try {
    const snap = await getDocs(query(collection(db, path), limit(limitCount)));
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Profile));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetProfile(userId: string): Promise<Profile | null> {
  const cleanId = sanitizeId(userId);
  const path = `profiles/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'profiles', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Profile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbUpsertProfile(profile: Partial<Profile> & { id: string }): Promise<void> {
  const cleanId = sanitizeId(profile.id);
  const path = `profiles/${cleanId}`;
  try {
    const now = new Date().toISOString();
    const admin = isAdminSession();
    const profileRef = doc(db, 'profiles', cleanId);
    const pubRef = doc(db, 'public_profiles', cleanId);

    const existingSnap = await getDoc(profileRef).catch(() => null);
    const exists = Boolean(existingSnap?.exists());

    if (!exists) {
      const privDoc = stripUndefined({
        id: cleanId,
        email: truncateStr(profile.email, 254),
        phone: truncateStr(profile.phone, 32),
        username: truncateStr(profile.username, 64),
        display_name: truncateStr(profile.display_name, 120),
        avatar_url: truncateStr(profile.avatar_url, 1024),
        bio: truncateStr(profile.bio, 5000),
        role: admin ? (profile.role || 'user') : 'user',
        is_artist: admin ? Boolean(profile.is_artist ?? false) : false,
        upload_access: admin ? truncateStr(profile.upload_access || 'inactive', 32) : 'inactive',
        created_at: profile.created_at || now,
        updated_at: now,
      });
      await setDoc(profileRef, privDoc);

      const pubDoc = stripUndefined({
        id: cleanId,
        username: truncateStr(profile.username, 64),
        display_name: truncateStr(profile.display_name, 120),
        avatar_url: truncateStr(profile.avatar_url, 1024),
        bio: truncateStr(profile.bio, 5000),
        is_artist: admin ? Boolean(profile.is_artist ?? false) : false,
        created_at: profile.created_at || now,
      });
      await setDoc(pubRef, pubDoc, { merge: true });
      return;
    }

    // Document already exists — update ONLY provided & permitted fields so Firestore rules' affectedKeys() passes
    const privUpdates: Record<string, any> = { updated_at: now };
    if (profile.username !== undefined) privUpdates.username = truncateStr(profile.username, 64);
    if (profile.display_name !== undefined) privUpdates.display_name = truncateStr(profile.display_name, 120);
    if (profile.avatar_url !== undefined) privUpdates.avatar_url = truncateStr(profile.avatar_url, 1024);
    if (profile.bio !== undefined) privUpdates.bio = truncateStr(profile.bio, 5000);
    if (profile.phone !== undefined) privUpdates.phone = truncateStr(profile.phone, 32);

    if (admin) {
      if (profile.email !== undefined) privUpdates.email = truncateStr(profile.email, 254);
      if (profile.role !== undefined) privUpdates.role = profile.role;
      if (profile.is_artist !== undefined) privUpdates.is_artist = Boolean(profile.is_artist);
      if (profile.upload_access !== undefined) privUpdates.upload_access = truncateStr(profile.upload_access, 32);
    }

    const cleanPrivUpdates = stripUndefined(privUpdates);
    if (Object.keys(cleanPrivUpdates).length > 0) {
      await updateDoc(profileRef, cleanPrivUpdates);
    }

    const pubUpdates: Record<string, any> = {};
    if (profile.username !== undefined) pubUpdates.username = truncateStr(profile.username, 64);
    if (profile.display_name !== undefined) pubUpdates.display_name = truncateStr(profile.display_name, 120);
    if (profile.avatar_url !== undefined) pubUpdates.avatar_url = truncateStr(profile.avatar_url, 1024);
    if (profile.bio !== undefined) pubUpdates.bio = truncateStr(profile.bio, 5000);
    if (admin && profile.is_artist !== undefined) pubUpdates.is_artist = Boolean(profile.is_artist);

    const cleanPubUpdates = stripUndefined(pubUpdates);
    if (Object.keys(cleanPubUpdates).length > 0) {
      const pubSnap = await getDoc(pubRef).catch(() => null);
      if (pubSnap?.exists()) {
        await updateDoc(pubRef, cleanPubUpdates);
      } else {
        await setDoc(
          pubRef,
          stripUndefined({
            id: cleanId,
            ...cleanPubUpdates,
            is_artist: admin ? Boolean(profile.is_artist ?? false) : false,
            created_at: existingSnap?.data()?.created_at || now,
          })
        );
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================
// BANNERS, SPONSORS, PLANS, SETTINGS
// ============================================================
export async function fbGetBanners(activeOnly = true, limitCount = 50): Promise<HeroBanner[]> {
  const path = 'hero_banners';
  try {
    const qRef = activeOnly
      ? query(collection(db, path), where('is_active', '==', true), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as HeroBanner)
      .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetSponsors(activeOnly = true, limitCount = 50): Promise<Sponsor[]> {
  const path = 'sponsors';
  try {
    const qRef = activeOnly
      ? query(collection(db, path), where('is_active', '==', true), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Sponsor)
      .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetUploadPlans(activeOnly = true, limitCount = 50): Promise<UploadPlan[]> {
  const path = 'upload_plans';
  try {
    const qRef = activeOnly
      ? query(collection(db, path), where('is_active', '==', true), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as UploadPlan)
      .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetSettings(includePrivate = false, limitCount = 200): Promise<Record<string, string>> {
  const path = 'app_settings';
  try {
    const qRef = includePrivate && isAdminSession()
      ? query(collection(db, path), limit(limitCount))
      : query(collection(db, path), where('is_public', '==', true), limit(limitCount));
    const snap = await getDocs(qRef);
    const map: Record<string, string> = {};
    snap.docs.forEach((d) => {
      const data = d.data();
      map[data.key || d.id] = typeof data.value === 'string' ? data.value : JSON.stringify(data.value ?? '');
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbUpsertSetting(key: string, value: string, description?: string): Promise<void> {
  const cleanKey = sanitizeId(key);
  const path = `app_settings/${cleanKey}`;
  try {
    const lower = cleanKey.toLowerCase();
    const isSensitive =
      lower.includes('secret') ||
      lower.includes('private') ||
      lower.includes('password') ||
      lower.includes('api_key') ||
      lower.includes('token');
    await setDoc(
      doc(db, 'app_settings', cleanKey),
      stripUndefined({
        key: cleanKey,
        value: truncateStr(value, 500000) ?? '',
        description: truncateStr(description, 500),
        is_public: !isSensitive,
        updated_at: new Date().toISOString(),
      }),
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fbDeleteSetting(key: string): Promise<void> {
  const cleanKey = sanitizeId(key);
  const path = `app_settings/${cleanKey}`;
  try {
    await deleteDoc(doc(db, 'app_settings', cleanKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================
// AWARDS, CATEGORIES, NOMINEES, VOTES
// ============================================================
export async function fbGetAwards(activeOnly = true): Promise<Award[]> {
  const path = 'awards';
  try {
    const qRef = activeOnly
      ? query(collection(db, path), where('is_active', '==', true), limit(50))
      : query(collection(db, path), limit(50));
    const [awardsSnap, catsSnap, nomSnap] = await Promise.all([
      getDocs(qRef),
      getDocs(
        activeOnly
          ? query(collection(db, 'award_categories'), where('is_active', '==', true), limit(100))
          : query(collection(db, 'award_categories'), limit(100))
      ),
      getDocs(
        activeOnly
          ? query(collection(db, 'nominees'), where('nomination_status', 'in', ['approved', 'winner']), limit(250))
          : query(collection(db, 'nominees'), limit(250))
      ),
    ]);

    const nominees = nomSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Nominee);
    const categories = catsSnap.docs.map((d) => {
      const cat = { id: d.id, ...d.data() } as AwardCategory;
      cat.nominees = nominees.filter((n) => n.category_id === cat.id);
      return cat;
    });

    return sortByDateDesc(
      awardsSnap.docs.map((d) => {
        const award = { id: d.id, ...d.data() } as Award;
        award.award_categories = categories.filter((c) => c.award_id === award.id);
        return award;
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetAwardCategories(awardId?: string): Promise<AwardCategory[]> {
  const path = 'award_categories';
  try {
    const admin = isAdminSession();
    const catsQ = awardId
      ? (admin
          ? query(collection(db, path), where('award_id', '==', sanitizeId(awardId)), limit(100))
          : query(collection(db, path), where('award_id', '==', sanitizeId(awardId)), where('is_active', '==', true), limit(100)))
      : (admin
          ? query(collection(db, path), limit(100))
          : query(collection(db, path), where('is_active', '==', true), limit(100)));

    const [catsSnap, nomSnap] = await Promise.all([
      getDocs(catsQ),
      getDocs(
        admin
          ? query(collection(db, 'nominees'), limit(250))
          : query(collection(db, 'nominees'), where('nomination_status', 'in', ['approved', 'winner']), limit(250))
      ),
    ]);
    const nominees = nomSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Nominee);
    return catsSnap.docs.map((d) => {
      const cat = { id: d.id, ...d.data() } as AwardCategory;
      cat.nominees = nominees.filter((n) => n.category_id === cat.id);
      return cat;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetNominees(approvedOnly = true, limitCount = 250): Promise<Nominee[]> {
  const path = 'nominees';
  try {
    const qRef = approvedOnly
      ? query(collection(db, path), where('nomination_status', 'in', ['approved', 'winner']), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Nominee));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetNomineeById(id: string): Promise<Nominee | null> {
  const cleanId = sanitizeId(id);
  const path = `nominees/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'nominees', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Nominee) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbGetUserNominations(userId: string): Promise<Nominee[]> {
  const path = 'nominees';
  try {
    const snap = await getDocs(query(collection(db, path), where('user_id', '==', sanitizeId(userId)), limit(50)));
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Nominee));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbCreateNominee(payload: Partial<Nominee>): Promise<Nominee> {
  const id = sanitizeId(payload.id || `nom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `nominees/${id}`;
  try {
    const now = new Date().toISOString();
    const admin = isAdminSession();
    const docData = stripUndefined({
      id,
      user_id: sanitizeId(admin ? (payload.user_id || auth.currentUser?.uid || 'system') : (auth.currentUser?.uid || payload.user_id || 'system')),
      category_id: sanitizeId(payload.category_id || ''),
      name: truncateStr(payload.name || 'Nominee', 200) || 'Nominee',
      bio: truncateStr(payload.bio, 2000),
      photo_url: truncateStr(payload.photo_url, 1024),
      song_title: truncateStr(payload.song_title, 200),
      song_url: truncateStr(payload.song_url, 1024),
      video_url: truncateStr(payload.video_url, 1024),
      total_votes: admin ? Number(payload.total_votes ?? 0) : 0,
      payment_id: payload.payment_id ? sanitizeId(payload.payment_id) : null,
      registration_status: truncateStr(payload.registration_status || 'pending', 32),
      nomination_status: admin ? (payload.nomination_status || 'pending_review') : 'pending_payment',
      is_winner: admin ? Boolean(payload.is_winner ?? false) : false,
      created_at: payload.created_at || now,
    });
    await setDoc(doc(db, 'nominees', id), docData);
    return docData as Nominee;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbUpdateNominee(id: string, payload: Partial<Nominee>): Promise<Nominee | null> {
  const cleanId = sanitizeId(id);
  const path = `nominees/${cleanId}`;
  try {
    await updateDoc(doc(db, 'nominees', cleanId), stripUndefined({ ...payload }));
    const snap = await getDoc(doc(db, 'nominees', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Nominee) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fbDeleteNominee(id: string): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `nominees/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'nominees', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fbGetVotes(userId?: string, limitCount = 250): Promise<Vote[]> {
  const path = 'votes';
  try {
    const qRef = userId
      ? query(collection(db, path), where('user_id', '==', sanitizeId(userId)), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Vote));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetVoteById(id: string): Promise<Vote | null> {
  const cleanId = sanitizeId(id);
  const path = `votes/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'votes', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Vote) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbCreateVote(payload: Partial<Vote>): Promise<Vote> {
  const id = sanitizeId(payload.id || `vote_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `votes/${id}`;
  try {
    const now = new Date().toISOString();
    const admin = isAdminSession();
    const docData = stripUndefined({
      id,
      user_id: sanitizeId(admin ? (payload.user_id || auth.currentUser?.uid || 'system') : (auth.currentUser?.uid || payload.user_id || 'system')),
      nominee_id: sanitizeId(payload.nominee_id || ''),
      category_id: sanitizeId(payload.category_id || ''),
      amount: Number(payload.amount ?? 0),
      vote_count: Number(payload.vote_count ?? 1),
      payment_id: payload.payment_id ? sanitizeId(payload.payment_id) : null,
      payment_status: admin ? truncateStr(payload.payment_status || 'pending', 32) : 'pending',
      created_at: payload.created_at || now,
    });
    await setDoc(doc(db, 'votes', id), docData);
    return docData as Vote;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbUpdateVote(id: string, payload: Partial<Vote>): Promise<Vote | null> {
  const cleanId = sanitizeId(id);
  const path = `votes/${cleanId}`;
  try {
    await updateDoc(doc(db, 'votes', cleanId), stripUndefined({ ...payload }));
    const snap = await getDoc(doc(db, 'votes', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Vote) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fbDeleteVote(id: string): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `votes/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'votes', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================
// PAYMENTS, SUBSCRIPTIONS, LIKES, LIBRARY, DOWNLOADS, TRENDING
// ============================================================
export async function fbGetPayments(userId?: string, limitCount = 200): Promise<Payment[]> {
  const path = 'payments';
  try {
    const qRef = userId
      ? query(collection(db, path), where('user_id', '==', sanitizeId(userId)), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Payment));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetPaymentById(id: string): Promise<Payment | null> {
  const cleanId = sanitizeId(id);
  const path = `payments/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'payments', cleanId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as Payment) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbCreatePayment(payload: Partial<Payment>): Promise<Payment> {
  const id = sanitizeId(payload.id || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `payments/${id}`;
  try {
    const now = new Date().toISOString();
    const admin = isAdminSession();
    const docData = stripUndefined({
      id,
      user_id: sanitizeId(admin ? (payload.user_id || auth.currentUser?.uid || 'system') : (auth.currentUser?.uid || payload.user_id || 'system')),
      amount: Number(payload.amount ?? 0),
      currency: truncateStr(payload.currency || 'ZMW', 16),
      payment_method: truncateStr(payload.payment_method, 64),
      lipila_transaction_id: truncateStr(payload.lipila_transaction_id, 128),
      lipila_reference: truncateStr(payload.lipila_reference, 128),
      plan_id: payload.plan_id ? truncateStr(payload.plan_id, 128) : null,
      subscription_id: payload.subscription_id ? truncateStr(payload.subscription_id, 128) : null,
      payment_type: truncateStr(payload.payment_type || 'plan', 64) || 'plan',
      status: admin ? (payload.status || 'pending') : 'pending',
      failure_reason: truncateStr(payload.failure_reason, 500),
      phone_number: truncateStr(payload.phone_number, 32),
      idempotency_key: truncateStr(payload.idempotency_key, 128),
      metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : null,
      created_at: payload.created_at || now,
      updated_at: now,
    });
    await setDoc(doc(db, 'payments', id), docData);
    return docData as Payment;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbUpdatePayment(id: string, payload: Partial<Payment>): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `payments/${cleanId}`;
  try {
    await updateDoc(doc(db, 'payments', cleanId), stripUndefined({ ...payload, updated_at: new Date().toISOString() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fbGetSubscriptions(userId: string, limitCount = 50): Promise<UserSubscription[]> {
  const path = 'user_subscriptions';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('user_id', '==', sanitizeId(userId)), limit(limitCount))
    );
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as UserSubscription));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetDownloads(userId?: string, limitCount = 200): Promise<Download[]> {
  const path = 'downloads';
  try {
    const qRef = userId
      ? query(collection(db, path), where('user_id', '==', sanitizeId(userId)), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Download));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbRecordDownload(payload: Omit<Download, 'id' | 'downloaded_at'>): Promise<void> {
  const id = sanitizeId(`dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `downloads/${id}`;
  try {
    const now = new Date().toISOString();
    const resolvedUid = sanitizeId(isAdminSession() ? payload.user_id : (auth.currentUser?.uid || payload.user_id));
    await setDoc(
      doc(db, 'downloads', id),
      stripUndefined({
        id,
        user_id: resolvedUid,
        content_id: sanitizeId(payload.content_id),
        content_type: payload.content_type === 'video' ? 'video' : 'song',
        file_url: truncateStr(payload.file_url || '', 1024) || '',
        title: truncateStr(payload.title || 'Track', 200) || 'Track',
        artist_name: truncateStr(payload.artist_name, 200),
        cover_url: truncateStr(payload.cover_url, 1024),
        downloaded_at: now,
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbGetLikedContentIds(userId: string, contentType: 'song' | 'video' | 'artist'): Promise<string[]> {
  const path = 'content_likes';
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where('user_id', '==', sanitizeId(userId)),
        where('content_type', '==', contentType),
        limit(250)
      )
    );
    return snap.docs.map((d) => String(d.data().content_id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbToggleLike(userId: string, contentId: string, contentType: 'song' | 'video'): Promise<boolean> {
  const cleanUid = sanitizeId(auth.currentUser?.uid && !isAdminSession() ? auth.currentUser.uid : userId);
  const cleanCid = sanitizeId(contentId);
  const likeId = sanitizeId(`${cleanUid}_${contentType}_${cleanCid}`);
  const path = `content_likes/${likeId}`;
  try {
    const ref = doc(db, 'content_likes', likeId);
    const snap = await getDoc(ref);
    const targetCol = contentType === 'song' ? 'songs' : 'videos';
    if (snap.exists()) {
      await deleteDoc(ref);
      await updateDoc(doc(db, targetCol, cleanCid), { like_count: increment(-1), updated_at: new Date().toISOString() }).catch(() => {});
      return false;
    }
    await setDoc(ref, {
      id: likeId,
      user_id: cleanUid,
      content_id: cleanCid,
      content_type: contentType,
      created_at: new Date().toISOString(),
    });
    await updateDoc(doc(db, targetCol, cleanCid), { like_count: increment(1), updated_at: new Date().toISOString() }).catch(() => {});
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fbGetSavedContentIds(userId: string, contentType: 'song' | 'video'): Promise<string[]> {
  const path = 'user_library';
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where('user_id', '==', sanitizeId(userId)),
        where('content_type', '==', contentType),
        limit(250)
      )
    );
    return snap.docs.map((d) => String(d.data().content_id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbToggleSave(userId: string, contentId: string, contentType: 'song' | 'video'): Promise<boolean> {
  const cleanUid = sanitizeId(auth.currentUser?.uid && !isAdminSession() ? auth.currentUser.uid : userId);
  const cleanCid = sanitizeId(contentId);
  const itemId = sanitizeId(`${cleanUid}_${contentType}_${cleanCid}`);
  const path = `user_library/${itemId}`;
  try {
    const ref = doc(db, 'user_library', itemId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      id: itemId,
      user_id: cleanUid,
      content_id: cleanCid,
      content_type: contentType,
      created_at: new Date().toISOString(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fbCheckIsFollowing(userId: string, artistId: string): Promise<boolean> {
  const cleanUid = sanitizeId(userId);
  const cleanAid = sanitizeId(artistId);
  const likeId = sanitizeId(`${cleanUid}_artist_${cleanAid}`);
  const path = `content_likes/${likeId}`;
  try {
    const snap = await getDoc(doc(db, 'content_likes', likeId));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fbToggleFollowArtist(userId: string, artistId: string): Promise<boolean> {
  const cleanUid = sanitizeId(auth.currentUser?.uid && !isAdminSession() ? auth.currentUser.uid : userId);
  const cleanAid = sanitizeId(artistId);
  const likeId = sanitizeId(`${cleanUid}_artist_${cleanAid}`);
  const path = `content_likes/${likeId}`;
  try {
    const ref = doc(db, 'content_likes', likeId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      id: likeId,
      user_id: cleanUid,
      content_id: cleanAid,
      content_type: 'artist',
      created_at: new Date().toISOString(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fbGetWeeklyTrending(limitCount = 100): Promise<WeeklyTrending[]> {
  const path = 'weekly_trending';
  try {
    const snap = await getDocs(query(collection(db, path), limit(limitCount)));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as WeeklyTrending)
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetWinnersOfMonth(publishedOnly = true, limitCount = 50): Promise<WinnerOfMonth[]> {
  const path = 'winner_of_month';
  try {
    const qRef = publishedOnly
      ? query(collection(db, path), where('is_published', '==', true), limit(limitCount))
      : query(collection(db, path), limit(limitCount));
    const snap = await getDocs(qRef);
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WinnerOfMonth));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbGetNotifications(userId?: string, limitCount = 50): Promise<Notification[]> {
  const path = 'notifications';
  try {
    const qRef = userId
      ? query(collection(db, path), where('user_id', '==', sanitizeId(userId)), limit(limitCount))
      : query(collection(db, path), where('user_id', '==', null), limit(limitCount));
    const snap = await getDocs(qRef);
    return sortByDateDesc(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Notification));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fbCreateNotification(payload: {
  id?: string;
  user_id?: string | null;
  title: string;
  message: string;
  type?: string;
  notification_type?: string;
  link?: string;
}): Promise<void> {
  const id = sanitizeId(payload.id || `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `notifications/${id}`;
  try {
    await setDoc(
      doc(db, 'notifications', id),
      stripUndefined({
        id,
        user_id: payload.user_id ? sanitizeId(payload.user_id) : null,
        title: truncateStr(payload.title || 'Notification', 200) || 'Notification',
        message: truncateStr(payload.message || '', 2000) || '',
        type: truncateStr(payload.type || 'info', 64),
        notification_type: truncateStr(payload.notification_type || 'general', 64) || 'general',
        link: truncateStr(payload.link, 512),
        is_read: false,
        created_at: new Date().toISOString(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fbMarkNotificationRead(id: string): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `notifications/${cleanId}`;
  try {
    await updateDoc(doc(db, 'notifications', cleanId), { is_read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fbMarkAllNotificationsRead(userId: string): Promise<void> {
  const path = 'notifications';
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where('user_id', '==', sanitizeId(userId)),
        where('is_read', '==', false),
        limit(100)
      )
    );
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => {
      batch.update(d.ref, { is_read: true });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fbDeleteNotification(id: string): Promise<void> {
  const cleanId = sanitizeId(id);
  const path = `notifications/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'notifications', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fbClearUserNotifications(userId: string): Promise<void> {
  const path = 'notifications';
  try {
    const snap = await getDocs(query(collection(db, path), where('user_id', '==', sanitizeId(userId)), limit(100)));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
