-- Security hardening for Zedvevo song payment & auto-publish pipeline
-- Run this in Supabase SQL Editor after creating song_payments, song_upload_jobs,
-- song_publish_queue, and public.process_song_payment.

ALTER TABLE public.song_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.song_upload_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.song_publish_queue ENABLE ROW LEVEL SECURITY;

-- Owner-only read policies (writes happen exclusively through the backend service_role)
DROP POLICY IF EXISTS "song_payments_select_own" ON public.song_payments;
CREATE POLICY "song_payments_select_own"
  ON public.song_payments
  FOR SELECT
  TO authenticated
  USING (artist_id = auth.uid());

DROP POLICY IF EXISTS "song_upload_jobs_select_own" ON public.song_upload_jobs;
CREATE POLICY "song_upload_jobs_select_own"
  ON public.song_upload_jobs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.song_payments p
      WHERE p.id = song_upload_jobs.payment_id
        AND p.artist_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "song_publish_queue_select_own" ON public.song_publish_queue;
CREATE POLICY "song_publish_queue_select_own"
  ON public.song_publish_queue
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.song_payments p
      WHERE p.id = song_publish_queue.payment_id
        AND p.artist_id = auth.uid()
    )
  );

-- Lock down SECURITY DEFINER RPC so clients cannot forge p_success = true
REVOKE ALL ON FUNCTION public.process_song_payment(UUID, BOOLEAN, JSONB) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.process_song_payment(UUID, BOOLEAN, JSONB) FROM anon;
REVOKE EXECUTE ON FUNCTION public.process_song_payment(UUID, BOOLEAN, JSONB) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.process_song_payment(UUID, BOOLEAN, JSONB) TO service_role;
