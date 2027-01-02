import crypto from 'node:crypto';
import { getSupabaseWriteClient, resolveWriteClient } from './supabaseService.ts';

export type SongPaymentDbStatus = 'PENDING' | 'SUCCESSFUL' | 'FAILED';
export type SongUploadJobDbStatus = 'PENDING' | 'QUEUED' | 'UPLOADING' | 'PUBLISHED' | 'FAILED';
export type SongPublishQueueDbStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface SongPaymentRow {
  id: string;
  artist_id: string;
  song_id: string | null;
  amount: number;
  currency: string;
  payment_reference: string;
  payment_status: SongPaymentDbStatus;
  gateway_response: Record<string, unknown> | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SongUploadJobRow {
  id: string;
  song_id: string;
  payment_id: string;
  upload_status: SongUploadJobDbStatus;
  attempts: number;
  error_message: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SongPublishQueueRow {
  id: string;
  song_id: string;
  payment_id: string;
  status: SongPublishQueueDbStatus;
  attempts: number;
  next_retry_at: string;
  created_at: string;
}

export interface SongPipelineEntry {
  paymentId: string;
  paymentReference: string;
  songId: string | null;
  amount: number;
  currency: string;
  paymentStatus: SongPaymentDbStatus;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  uploadStatus: SongUploadJobDbStatus | null;
  queueStatus: SongPublishQueueDbStatus | null;
  attempts: number;
  errorMessage: string | null;
  publishedAt: string | null;
  nextRetryAt: string | null;
  title?: string;
  uploadId?: string;
  contentId?: string;
  failureReason?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Deterministic RFC-4122 UUID derived from an arbitrary string seed so that
 * app uploadIds (e.g. "song_1234_abc") consistently map to the exact same UUID
 * across song_payments, song_upload_jobs, and song_publish_queue.
 */
export function toDeterministicUuid(seed: string): string {
  const clean = String(seed || '').trim();
  if (isUuid(clean)) return clean.toLowerCase();
  const hash = crypto.createHash('sha256').update(`zedvevo-song:${clean || 'unknown'}`).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4 shape
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function isMissingTableOrRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42883' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

function sanitizeGatewayResponse(raw: unknown, meta?: { title?: string; uploadId?: string; failureReason?: string; contentId?: string }): Record<string, unknown> {
  const base: Record<string, unknown> =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : raw !== undefined && raw !== null
        ? { raw: String(raw).slice(0, 500) }
        : {};
  delete base.apiKey;
  delete base.secret;
  delete base.authorization;
  delete base.token;
  delete base.uploadAuthProof;
  delete base.uploadAuthToken;
  if (meta?.title) base.zed_title = String(meta.title).slice(0, 200);
  if (meta?.uploadId) base.zed_upload_id = String(meta.uploadId).slice(0, 160);
  if (meta?.failureReason) base.zed_failure_reason = String(meta.failureReason).slice(0, 480);
  if (meta?.contentId) base.zed_content_id = String(meta.contentId).slice(0, 160);
  try {
    const serialized = JSON.stringify(base);
    if (serialized.length > 16_000) {
      return {
        truncated: true,
        ...(meta?.title ? { zed_title: String(meta.title).slice(0, 200) } : {}),
        ...(meta?.uploadId ? { zed_upload_id: String(meta.uploadId).slice(0, 160) } : {}),
        ...(meta?.failureReason ? { zed_failure_reason: String(meta.failureReason).slice(0, 480) } : {}),
        ...(meta?.contentId ? { zed_content_id: String(meta.contentId).slice(0, 160) } : {}),
      };
    }
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch {
    return {
      ...(meta?.title ? { zed_title: String(meta.title).slice(0, 200) } : {}),
      ...(meta?.uploadId ? { zed_upload_id: String(meta.uploadId).slice(0, 160) } : {}),
      ...(meta?.failureReason ? { zed_failure_reason: String(meta.failureReason).slice(0, 480) } : {}),
    };
  }
}

function getPrivilegedOrScopedWriter(userAccessToken?: string): { client: NonNullable<ReturnType<typeof getSupabaseWriteClient>>; mode: 'service_role' | 'user_jwt' } | null {
  const adminClient = getSupabaseWriteClient();
  if (adminClient) return { client: adminClient, mode: 'service_role' };
  const scoped = resolveWriteClient(userAccessToken);
  if (!scoped) return null;
  return { client: scoped.client, mode: scoped.mode === 'secret' ? 'service_role' : 'user_jwt' };
}

export async function upsertSongPaymentPending(params: {
  artistId: string;
  uploadId?: string;
  paymentReference: string;
  amount: number;
  currency?: string;
  title?: string;
  gatewayResponse?: unknown;
  userAccessToken?: string;
}): Promise<{ ok: boolean; paymentId?: string; songId?: string; missingTable?: boolean; error?: string }> {
  const ref = String(params.paymentReference || '').trim();
  if (!ref) return { ok: false, error: 'Missing paymentReference.' };
  if (!isUuid(params.artistId)) return { ok: false, error: 'Artist ID is not a UUID.' };

  const writeCtx = getPrivilegedOrScopedWriter(params.userAccessToken);
  if (!writeCtx) return { ok: false, error: 'Supabase write client not configured.' };

  const songId = toDeterministicUuid(params.uploadId || ref);
  const nowIso = new Date().toISOString();
  const amountNum = Number.isFinite(Number(params.amount)) ? Math.max(0, Number(params.amount)) : 0;
  const currency = String(params.currency || 'ZMW').trim().slice(0, 12) || 'ZMW';

  try {
    // Check existing row first so we never downgrade a SUCCESSFUL payment
    const { data: existing, error: selErr } = await writeCtx.client
      .from('song_payments')
      .select('id, song_id, payment_status')
      .eq('payment_reference', ref)
      .maybeSingle();

    if (selErr && isMissingTableOrRpcError(selErr)) {
      return { ok: false, missingTable: true, error: selErr.message };
    }

    if (existing?.id) {
      if (existing.payment_status === 'SUCCESSFUL') {
        return {
          ok: true,
          paymentId: String(existing.id),
          songId: String(existing.song_id || songId),
        };
      }
      return {
        ok: true,
        paymentId: String(existing.id),
        songId: String(existing.song_id || songId),
      };
    }

    const { data: inserted, error: insErr } = await writeCtx.client
      .from('song_payments')
      .upsert(
        [
          {
            artist_id: params.artistId.trim(),
            song_id: songId,
            amount: amountNum,
            currency,
            payment_reference: ref,
            payment_status: 'PENDING',
            gateway_response: sanitizeGatewayResponse(params.gatewayResponse, {
              title: params.title,
              uploadId: params.uploadId,
            }),
            created_at: nowIso,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'payment_reference', ignoreDuplicates: true }
      )
      .select('id, song_id')
      .maybeSingle();

    if (insErr) {
      if (isMissingTableOrRpcError(insErr)) {
        return { ok: false, missingTable: true, error: insErr.message };
      }
      return { ok: false, error: insErr.message };
    }

    if (inserted?.id) {
      return {
        ok: true,
        paymentId: String(inserted.id),
        songId: String(inserted.song_id || songId),
      };
    }

    // Re-read in case ignoreDuplicates skipped return
    const { data: reread } = await writeCtx.client
      .from('song_payments')
      .select('id, song_id')
      .eq('payment_reference', ref)
      .maybeSingle();

    return {
      ok: Boolean(reread?.id),
      paymentId: reread?.id ? String(reread.id) : undefined,
      songId: reread?.song_id ? String(reread.song_id) : songId,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function processSongPaymentRpc(params: {
  paymentReference: string;
  artistId: string;
  uploadId?: string;
  amount: number;
  currency?: string;
  title?: string;
  success: boolean;
  failureReason?: string;
  gatewayResponse?: unknown;
  userAccessToken?: string;
}): Promise<{ ok: boolean; paymentId?: string; songId?: string; missingTable?: boolean; error?: string }> {
  const ref = String(params.paymentReference || '').trim();
  if (!ref) return { ok: false, error: 'Missing paymentReference.' };
  if (!isUuid(params.artistId)) return { ok: false, error: 'Artist ID is not a UUID.' };

  // Never trust client-side calls; require privileged server client when calling SECURITY DEFINER RPC
  const writeCtx = getPrivilegedOrScopedWriter(params.userAccessToken);
  if (!writeCtx) return { ok: false, error: 'Supabase write client not configured.' };

  const ensured = await upsertSongPaymentPending({
    artistId: params.artistId,
    uploadId: params.uploadId,
    paymentReference: ref,
    amount: params.amount,
    currency: params.currency,
    title: params.title,
    gatewayResponse: params.gatewayResponse,
    userAccessToken: params.userAccessToken,
  });

  if (!ensured.ok || !ensured.paymentId) {
    return ensured;
  }

  const cleanGateway = sanitizeGatewayResponse(params.gatewayResponse, {
    title: params.title,
    uploadId: params.uploadId,
    failureReason: params.success ? undefined : params.failureReason,
  });

  try {
    const { error: rpcErr } = await writeCtx.client.rpc('process_song_payment', {
      p_payment_id: ensured.paymentId,
      p_success: Boolean(params.success),
      p_gateway_response: cleanGateway,
    });

    if (!rpcErr) {
      return { ok: true, paymentId: ensured.paymentId, songId: ensured.songId };
    }

    if (isMissingTableOrRpcError(rpcErr)) {
      return { ok: false, missingTable: true, error: rpcErr.message };
    }

    // Fallback when service_role isn't configured and RPC execute is revoked from authenticated role
    if (writeCtx.mode !== 'service_role') {
      return { ok: false, error: `RPC requires service_role: ${rpcErr.message}` };
    }

    return { ok: false, error: rpcErr.message };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function updateSongUploadJobStatus(params: {
  paymentReference: string;
  songId?: string;
  contentId?: string;
  status: SongUploadJobDbStatus;
  errorMessage?: string;
  publishedAt?: string;
  incrementAttempt?: boolean;
  userAccessToken?: string;
}): Promise<{ ok: boolean; missingTable?: boolean; error?: string }> {
  const ref = String(params.paymentReference || '').trim();
  if (!ref) return { ok: false, error: 'Missing paymentReference.' };

  const writeCtx = getPrivilegedOrScopedWriter(params.userAccessToken);
  if (!writeCtx) return { ok: false, error: 'Supabase write client not configured.' };

  try {
    const { data: payment, error: payErr } = await writeCtx.client
      .from('song_payments')
      .select('id, song_id, payment_status, gateway_response')
      .eq('payment_reference', ref)
      .maybeSingle();

    if (payErr) {
      if (isMissingTableOrRpcError(payErr)) {
        return { ok: false, missingTable: true, error: payErr.message };
      }
      return { ok: false, error: payErr.message };
    }
    if (!payment?.id) return { ok: false, error: 'Payment row not found in song_payments.' };

    // Strict guard: NEVER mark a song upload job as UPLOADING or PUBLISHED unless payment is SUCCESSFUL
    if (
      (params.status === 'QUEUED' || params.status === 'UPLOADING' || params.status === 'PUBLISHED') &&
      payment.payment_status !== 'SUCCESSFUL'
    ) {
      return { ok: false, error: `Blocked: payment_status is ${payment.payment_status}, expected SUCCESSFUL.` };
    }

    const nowIso = new Date().toISOString();
    const resolvedSongId = String(payment.song_id || (params.songId ? toDeterministicUuid(params.songId) : toDeterministicUuid(ref)));

    // Fetch existing job row
    const { data: existingJob } = await writeCtx.client
      .from('song_upload_jobs')
      .select('id, upload_status, attempts')
      .eq('payment_id', payment.id)
      .maybeSingle();

    const prevAttempts = Number(existingJob?.attempts || 0);
    const nextAttempts = params.incrementAttempt ? prevAttempts + 1 : prevAttempts || (params.status === 'UPLOADING' ? 1 : 0);

    // Do not downgrade an already PUBLISHED job
    if (existingJob?.upload_status === 'PUBLISHED' && params.status !== 'PUBLISHED') {
      return { ok: true };
    }

    const jobPayload: Record<string, unknown> = {
      song_id: resolvedSongId,
      payment_id: payment.id,
      upload_status: params.status,
      attempts: nextAttempts,
      error_message:
        params.status === 'FAILED'
          ? String(params.errorMessage || 'Song upload failed.').slice(0, 480)
          : null,
      published_at:
        params.status === 'PUBLISHED'
          ? params.publishedAt || nowIso
          : null,
      updated_at: nowIso,
    };

    const { error: jobErr } = await writeCtx.client
      .from('song_upload_jobs')
      .upsert([jobPayload], { onConflict: 'payment_id' });

    if (jobErr) {
      if (isMissingTableOrRpcError(jobErr)) {
        return { ok: false, missingTable: true, error: jobErr.message };
      }
      return { ok: false, error: jobErr.message };
    }

    // Mirror status in song_publish_queue
    const queueStatus: SongPublishQueueDbStatus =
      params.status === 'PUBLISHED'
        ? 'COMPLETED'
        : params.status === 'UPLOADING'
          ? 'PROCESSING'
          : params.status === 'FAILED'
            ? 'FAILED'
            : 'QUEUED';

    const retryDelayMs = Math.min(30 * 60_000, Math.max(15_000, nextAttempts * 30_000));
    const nextRetryAt =
      queueStatus === 'FAILED'
        ? new Date(Date.now() + retryDelayMs).toISOString()
        : nowIso;

    const { error: qErr } = await writeCtx.client
      .from('song_publish_queue')
      .upsert(
        [
          {
            song_id: resolvedSongId,
            payment_id: payment.id,
            status: queueStatus,
            attempts: nextAttempts,
            next_retry_at: nextRetryAt,
          },
        ],
        { onConflict: 'payment_id' }
      );

    if (qErr && !isMissingTableOrRpcError(qErr)) {
      console.warn('[songPublishService] queue mirror failed:', qErr.message);
    }

    // Save published contentId inside gateway_response metadata without touching payment_status
    if (params.contentId && params.status === 'PUBLISHED') {
      const mergedMeta = sanitizeGatewayResponse(payment.gateway_response, {
        contentId: params.contentId,
      });
      await writeCtx.client
        .from('song_payments')
        .update({ gateway_response: mergedMeta, updated_at: nowIso })
        .eq('id', payment.id);
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function listArtistSongUploadPipeline(
  artistId: string,
  userAccessToken?: string
): Promise<{ ok: boolean; items: SongPipelineEntry[]; missingTable?: boolean; error?: string }> {
  if (!isUuid(artistId)) return { ok: true, items: [] };

  const clientCtx = getPrivilegedOrScopedWriter(userAccessToken);
  if (!clientCtx) return { ok: false, items: [], error: 'Supabase client not configured.' };

  try {
    const { data: payments, error: payErr } = await clientCtx.client
      .from('song_payments')
      .select('id, artist_id, song_id, amount, currency, payment_reference, payment_status, gateway_response, verified_at, created_at, updated_at')
      .eq('artist_id', artistId.trim())
      .order('created_at', { ascending: false })
      .limit(25);

    if (payErr) {
      if (isMissingTableOrRpcError(payErr)) {
        return { ok: true, items: [], missingTable: true };
      }
      return { ok: false, items: [], error: payErr.message };
    }

    const rows = (payments || []) as SongPaymentRow[];
    if (rows.length === 0) return { ok: true, items: [] };

    const paymentIds = rows.map((r) => r.id);

    const [{ data: jobsData }, { data: queueData }] = await Promise.all([
      clientCtx.client
        .from('song_upload_jobs')
        .select('id, song_id, payment_id, upload_status, attempts, error_message, published_at, created_at, updated_at')
        .in('payment_id', paymentIds),
      clientCtx.client
        .from('song_publish_queue')
        .select('id, song_id, payment_id, status, attempts, next_retry_at, created_at')
        .in('payment_id', paymentIds),
    ]);

    const jobByPaymentId = new Map<string, SongUploadJobRow>();
    for (const j of (jobsData || []) as SongUploadJobRow[]) {
      jobByPaymentId.set(j.payment_id, j);
    }

    const queueByPaymentId = new Map<string, SongPublishQueueRow>();
    for (const q of (queueData || []) as SongPublishQueueRow[]) {
      queueByPaymentId.set(q.payment_id, q);
    }

    const items: SongPipelineEntry[] = rows.map((p) => {
      const job = jobByPaymentId.get(p.id);
      const queue = queueByPaymentId.get(p.id);
      const meta = (p.gateway_response || {}) as Record<string, unknown>;
      return {
        paymentId: p.id,
        paymentReference: p.payment_reference,
        songId: p.song_id,
        amount: Number(p.amount || 0),
        currency: p.currency || 'ZMW',
        paymentStatus: p.payment_status,
        verifiedAt: p.verified_at,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
        uploadStatus: job?.upload_status || null,
        queueStatus: queue?.status || null,
        attempts: Math.max(Number(job?.attempts || 0), Number(queue?.attempts || 0)),
        errorMessage: job?.error_message || null,
        publishedAt: job?.published_at || null,
        nextRetryAt: queue?.next_retry_at || null,
        title: typeof meta.zed_title === 'string' ? meta.zed_title : undefined,
        uploadId: typeof meta.zed_upload_id === 'string' ? meta.zed_upload_id : undefined,
        contentId: typeof meta.zed_content_id === 'string' ? meta.zed_content_id : undefined,
        failureReason: typeof meta.zed_failure_reason === 'string' ? meta.zed_failure_reason : undefined,
      };
    });

    return { ok: true, items };
  } catch (err) {
    return { ok: false, items: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export async function authorizeSongRetryForPayment(params: {
  artistId: string;
  paymentReference: string;
  userAccessToken?: string;
}): Promise<{ ok: boolean; statusCode: number; error?: string; payment?: SongPaymentRow }> {
  const ref = String(params.paymentReference || '').trim();
  if (!ref) return { ok: false, statusCode: 400, error: 'Payment reference is required.' };
  if (!isUuid(params.artistId)) return { ok: false, statusCode: 403, error: 'Invalid artist account.' };

  const writeCtx = getPrivilegedOrScopedWriter(params.userAccessToken);
  if (!writeCtx) return { ok: false, statusCode: 503, error: 'Supabase write client not configured.' };

  const { data: payment, error: payErr } = await writeCtx.client
    .from('song_payments')
    .select('id, artist_id, song_id, amount, currency, payment_reference, payment_status, gateway_response, verified_at, created_at, updated_at')
    .eq('payment_reference', ref)
    .maybeSingle();

  if (payErr) {
    if (isMissingTableOrRpcError(payErr)) {
      return { ok: false, statusCode: 503, error: 'song_payments table is not available yet.' };
    }
    return { ok: false, statusCode: 500, error: payErr.message };
  }

  if (!payment) {
    return { ok: false, statusCode: 404, error: 'Payment record not found.' };
  }

  const row = payment as SongPaymentRow;
  if (row.artist_id !== params.artistId.trim()) {
    return { ok: false, statusCode: 403, error: 'You are not authorized to retry this payment.' };
  }

  if (row.payment_status !== 'SUCCESSFUL') {
    return {
      ok: false,
      statusCode: 402,
      error: `Upload blocked: payment status is ${row.payment_status}. Failed or pending payments cannot be published.`,
    };
  }

  const { data: existingJob } = await writeCtx.client
    .from('song_upload_jobs')
    .select('upload_status')
    .eq('payment_id', row.id)
    .maybeSingle();

  if (existingJob?.upload_status === 'PUBLISHED') {
    return { ok: false, statusCode: 409, error: 'This song has already been published.' };
  }

  const queueRes = await updateSongUploadJobStatus({
    paymentReference: ref,
    songId: row.song_id || undefined,
    status: 'QUEUED',
    userAccessToken: params.userAccessToken,
  });

  if (!queueRes.ok) {
    return { ok: false, statusCode: 500, error: queueRes.error || 'Could not re-queue upload job.' };
  }

  return { ok: true, statusCode: 200, payment: row };
}
