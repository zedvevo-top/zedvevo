import crypto from 'node:crypto';
import {
  fetchExistingSupabasePayload,
  listSupabaseRows,
  resolveWriteClient,
  upsertLipilaTransactionRowInSupabase,
} from './supabaseService.ts';

export const ALBUM_UPLOAD_FEE_ZMW = 75;
export const ALBUM_CURRENCY = 'ZMW';

const SB_ALBUM_TX_KEY = 'album_payment_transactions_v1';

export type AlbumType = 'EP' | 'Full Album';
export type AlbumPaymentStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'declined'
  | 'insufficient_funds'
  | 'cancelled'
  | 'timeout'
  | 'admin_free';

export interface AlbumTrackDraft {
  id: string;
  trackNumber: number;
  title: string;
  audioUrl: string;
  duration?: string;
  durationSec?: number;
  featuredArtists?: string;
  producerCredits?: string;
}

export interface AlbumPaymentTransaction {
  id: string;
  paymentReference: string;
  albumId: string;
  userId: string;
  userEmail: string;
  artistName: string;
  albumTitle: string;
  albumType: AlbumType;
  trackCount: number;
  amount: number;
  currency: string;
  paymentMethod: string;
  phoneNumber: string;
  status: AlbumPaymentStatus;
  adminBypass: boolean;
  providerTransactionId?: string;
  checkoutUrl?: string;
  failureReason?: string;
  statusMessage?: string;
  verifiedAt?: string;
  albumPayload?: {
    title: string;
    coverUrl: string;
    description: string;
    genre: string;
    releaseDate: string;
    albumType: AlbumType;
    featuredArtists?: string;
    producerCredits?: string;
    tracks: AlbumTrackDraft[];
    slug: string;
  };
  createdAt: string;
  updatedAt: string;
}

export function slugifyAlbumTitle(title: string, fallbackId: string): string {
  const base = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const tail = String(fallbackId || '').replace(/[^a-z0-9]/gi, '').slice(-6).toLowerCase();
  return base ? `${base}-${tail || 'alb'}` : `album-${tail || Date.now()}`;
}

async function readAlbumTxMap(): Promise<Record<string, AlbumPaymentTransaction>> {
  try {
    const row = await fetchExistingSupabasePayload('app_settings', SB_ALBUM_TX_KEY);
    if (row && typeof row === 'object' && 'value' in row && row.value && typeof row.value === 'object') {
      return row.value as Record<string, AlbumPaymentTransaction>;
    }
  } catch {
    // ignore
  }
  return {};
}

async function writeAlbumTxMap(map: Record<string, AlbumPaymentTransaction>, sbToken?: string): Promise<boolean> {
  try {
    const writer = resolveWriteClient(sbToken);
    if (!writer) return false;
    const nowIso = new Date().toISOString();
    const { error } = await writer.client.from('app_settings').upsert(
      {
        id: SB_ALBUM_TX_KEY,
        payload: { id: SB_ALBUM_TX_KEY, value: map, updatedAt: nowIso },
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function getAlbumPaymentTx(referenceId: string): Promise<AlbumPaymentTransaction | null> {
  const map = await readAlbumTxMap();
  return map[referenceId] || null;
}

export async function saveAlbumPaymentTx(tx: AlbumPaymentTransaction, sbToken?: string): Promise<void> {
  const nowIso = new Date().toISOString();
  const nextTx: AlbumPaymentTransaction = { ...tx, updatedAt: nowIso };
  const map = await readAlbumTxMap();
  map[nextTx.paymentReference] = nextTx;
  await writeAlbumTxMap(map, sbToken);

  const writeCtx = resolveWriteClient(sbToken);
  if (writeCtx) {
    try {
      const { error } = await writeCtx.client.from('album_payment_transactions').upsert(
        [
          {
            payment_reference: nextTx.paymentReference,
            album_id: nextTx.albumId,
            user_id: nextTx.userId,
            user_email: nextTx.userEmail || null,
            artist_name: nextTx.artistName || null,
            album_title: nextTx.albumTitle || null,
            album_type: nextTx.albumType || 'Full Album',
            track_count: Number(nextTx.trackCount || 0),
            amount: Number(nextTx.amount || 0),
            currency: nextTx.currency || ALBUM_CURRENCY,
            payment_method: nextTx.paymentMethod || 'Mobile Money',
            phone_number: nextTx.phoneNumber || null,
            status: nextTx.status,
            provider_transaction_id: nextTx.providerTransactionId || null,
            checkout_url: nextTx.checkoutUrl || null,
            failure_reason: nextTx.failureReason || null,
            admin_bypass: Boolean(nextTx.adminBypass),
            verified_at: nextTx.verifiedAt || null,
            created_at: nextTx.createdAt || nowIso,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'payment_reference' }
      );
      if (error && error.code !== 'PGRST205' && error.code !== '42P01') {
        console.warn('[album-tx] album_payment_transactions upsert warning:', error.message);
      }
    } catch (err) {
      console.warn('[album-tx] album_payment_transactions error:', err instanceof Error ? err.message : String(err));
    }
  }

  const mirrorRes = await upsertLipilaTransactionRowInSupabase(
    {
      id: nextTx.paymentReference,
      paymentReference: nextTx.paymentReference,
      providerTransactionId: nextTx.providerTransactionId,
      userId: nextTx.userId || '',
      userEmail: nextTx.userEmail || '',
      uploadId: nextTx.albumId || 'album_upload',
      uploadType: 'album',
      title: `Album · ${nextTx.albumTitle || 'Untitled'}`,
      amount: Number(nextTx.amount || 0),
      currency: nextTx.currency || ALBUM_CURRENCY,
      paymentMethod: nextTx.paymentMethod || 'Mobile Money',
      phoneNumber: nextTx.phoneNumber || '',
      status: nextTx.status === 'admin_free' ? 'paid' : nextTx.status,
      workflowStatus:
        nextTx.status === 'paid' || nextTx.status === 'admin_free'
          ? 'UPLOAD_COMPLETED'
          : nextTx.status === 'pending'
            ? 'PENDING_PAYMENT'
            : 'PAYMENT_FAILED',
      failureReason: nextTx.failureReason,
      statusMessage: nextTx.statusMessage,
      verifiedAt: nextTx.verifiedAt,
      createdAt: nextTx.createdAt || nowIso,
      updatedAt: nowIso,
    },
    sbToken ? { userAccessToken: sbToken } : undefined
  ).catch((err) => ({ ok: false, error: String(err) }));
  if (!mirrorRes.ok) {
    console.warn('[album-tx] lipila_transactions upsert warning:', mirrorRes.error);
  }
}

export async function listAlbumPaymentTxs(filter?: { userId?: string }): Promise<AlbumPaymentTransaction[]> {
  const map = await readAlbumTxMap();
  const list = Object.values(map).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  if (filter?.userId) return list.filter((t) => t.userId === filter.userId);
  return list;
}

export async function publishPaidOrAdminAlbumToSupabase(params: {
  albumId: string;
  userId: string;
  artistName: string;
  title: string;
  coverUrl: string;
  description: string;
  genre: string;
  releaseDate: string;
  albumType: AlbumType;
  featuredArtists?: string;
  producerCredits?: string;
  tracks: AlbumTrackDraft[];
  paymentReference: string;
  paymentStatus: 'paid' | 'admin_free';
  amountPaidZmw: number;
  adminBypass: boolean;
  slug?: string;
  sbToken?: string;
}): Promise<{ ok: boolean; album?: Record<string, unknown>; error?: string }> {
  const client = resolveWriteClient(params.sbToken);
  if (!client) {
    return { ok: false, error: 'Supabase write client is unavailable. Check SUPABASE_SECRET_KEY.' };
  }
  const nowIso = new Date().toISOString();
  const slug = params.slug || slugifyAlbumTitle(params.title, params.albumId);

  // Save each track into music_tracks so existing music player, downloads, and SEO song routes work seamlessly
  const trackIds: string[] = [];
  const sortedTracks = [...params.tracks].sort((a, b) => a.trackNumber - b.trackNumber);
  for (let i = 0; i < sortedTracks.length; i += 1) {
    const tr = sortedTracks[i];
    const trackId = tr.id && !tr.id.startsWith('tmp_') ? tr.id : `trk_${params.albumId}_${i + 1}_${crypto.randomBytes(2).toString('hex')}`;
    trackIds.push(trackId);
    const trackSlug = `${slugifyAlbumTitle(tr.title, trackId)}`;
    const trackPayload = {
      id: trackId,
      slug: trackSlug,
      title: tr.title.trim(),
      artistId: params.userId,
      artistName: params.artistName,
      featuring: tr.featuredArtists || params.featuredArtists || '',
      producer: tr.producerCredits || params.producerCredits || '',
      album: params.title.trim(),
      albumId: params.albumId,
      trackNumber: i + 1,
      genre: params.genre || 'Music',
      duration: tr.duration || '0:00',
      durationSec: Number(tr.durationSec || 0),
      coverUrl: params.coverUrl,
      ogImageUrl: params.coverUrl,
      mobileThumbnailUrl: params.coverUrl,
      imageAlt: `${params.artistName} - ${tr.title.trim()} cover artwork`,
      seoTitle: `${params.artistName} - ${tr.title.trim()} | Zedvevo`,
      seoDescription: `Stream and download ${tr.title.trim()} by ${params.artistName} from the ${params.albumType} "${params.title.trim()}" on Zedvevo.`,
      audioUrl: tr.audioUrl,
      originalAudioUrl: tr.audioUrl,
      downloadPermitted: true,
      description: `${tr.title.trim()} — Track ${i + 1} from ${params.title.trim()} by ${params.artistName}.`,
      releaseDate: params.releaseDate || nowIso.slice(0, 10),
      plays: 0,
      likes: 0,
      downloads: 0,
      isPublished: true,
      isPaidPublish: !params.adminBypass,
      copyrightConfirmed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const { error: trErr } = await client.client.from('music_tracks').upsert(
      {
        id: trackId,
        payload: trackPayload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (trErr) {
      return { ok: false, error: `Failed to save track "${tr.title}": ${trErr.message}` };
    }
  }

  const albumPayload: Record<string, unknown> = {
    id: params.albumId,
    slug,
    title: params.title.trim(),
    artistId: params.userId,
    artistName: params.artistName,
    coverUrl: params.coverUrl,
    ogImageUrl: params.coverUrl,
    mobileThumbnailUrl: params.coverUrl,
    imageAlt: `${params.artistName} - ${params.title.trim()} ${params.albumType} cover artwork`,
    genre: params.genre || 'Music',
    releaseDate: params.releaseDate || nowIso.slice(0, 10),
    description: params.description.trim(),
    albumType: params.albumType,
    featuredArtists: params.featuredArtists || '',
    producerCredits: params.producerCredits || '',
    trackIds,
    tracks: sortedTracks.map((tr, idx) => ({
      id: trackIds[idx],
      trackNumber: idx + 1,
      title: tr.title.trim(),
      audioUrl: tr.audioUrl,
      duration: tr.duration || '0:00',
      durationSec: Number(tr.durationSec || 0),
      featuredArtists: tr.featuredArtists || '',
      producerCredits: tr.producerCredits || '',
    })),
    seoTitle: `${params.artistName} - ${params.title.trim()} (${params.albumType}) | Zedvevo`,
    seoDescription:
      params.description.trim().slice(0, 155) ||
      `Stream ${params.title.trim()}, a ${sortedTracks.length}-track ${params.albumType} by ${params.artistName} on Zedvevo.`,
    paymentReference: params.paymentReference,
    paymentStatus: params.paymentStatus,
    amountPaidZmw: params.amountPaidZmw,
    paidByAdminBypass: params.adminBypass,
    likes: 0,
    plays: 0,
    featured: false,
    isPublished: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const { error: albErr } = await client.client.from('albums').upsert(
    {
      id: params.albumId,
      payload: albumPayload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );
  if (albErr) {
    return { ok: false, error: `Failed to save album: ${albErr.message}` };
  }
  return { ok: true, album: albumPayload };
}

export async function getAdminAlbumSummary(currentAlbumFeeZmw = ALBUM_UPLOAD_FEE_ZMW) {
  const [albums, txs] = await Promise.all([
    listSupabaseRows('albums', 1000).catch(() => []),
    listAlbumPaymentTxs(),
  ]);
  const totalAlbums = albums.length;
  const publishedAlbums = albums.filter((a) => a.isPublished !== false).length;
  const pendingAlbums = txs.filter((t) => t.status === 'pending').length;
  const paidAlbums = albums.filter((a) => a.paymentStatus === 'paid').length;
  const freeAdminAlbums = albums.filter((a) => a.paidByAdminBypass === true || a.paymentStatus === 'admin_free').length;
  const revenueZmw = txs
    .filter((t) => t.status === 'paid' && !t.adminBypass)
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  return {
    summary: {
      totalAlbums,
      pendingAlbums,
      publishedAlbums,
      paidAlbums,
      freeAdminAlbums,
      revenueZmw,
      albumFeeZmw: currentAlbumFeeZmw,
    },
    albums,
    transactions: txs,
  };
}
