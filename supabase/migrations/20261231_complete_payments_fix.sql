-- =============================================================================
-- Zedvevo Complete Payments Schema, RLS Hardening, Realtime & Backfill
-- Safe to run multiple times (fully idempotent). Never drops or resets data.
-- Run this once in Supabase Dashboard -> SQL Editor -> New Query -> Run.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Ensure existing core payment tables exist with all required columns
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lipila_transactions (
  id TEXT PRIMARY KEY,
  payment_reference TEXT UNIQUE NOT NULL,
  provider_transaction_id TEXT,
  user_id TEXT,
  user_email TEXT,
  upload_id TEXT,
  upload_type TEXT,
  title TEXT,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_method TEXT,
  phone_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  workflow_status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
  failure_reason TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.routenote_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL UNIQUE,
  artist_id TEXT NOT NULL UNIQUE,
  payment_id UUID,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 150.00,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_reference TEXT NOT NULL UNIQUE,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  payment_method TEXT,
  provider_transaction_id TEXT,
  user_email TEXT,
  display_name TEXT,
  access_granted BOOLEAN NOT NULL DEFAULT FALSE,
  access_granted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  granted_by TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.routenote_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  artist_id TEXT NOT NULL,
  user_email TEXT,
  display_name TEXT,
  purpose TEXT NOT NULL DEFAULT 'routenote_permanent_access',
  description TEXT NOT NULL DEFAULT 'Zedvevo RouteNote Permanent Distribution Access',
  amount NUMERIC(12, 2) NOT NULL DEFAULT 150.00,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_method TEXT NOT NULL,
  phone_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  provider_transaction_id TEXT,
  checkout_url TEXT,
  failure_reason TEXT,
  status_message TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.album_payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference TEXT UNIQUE NOT NULL,
  album_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  user_email TEXT,
  artist_name TEXT,
  album_title TEXT,
  album_type TEXT NOT NULL DEFAULT 'Full Album',
  track_count INTEGER NOT NULL DEFAULT 0,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 75.00,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_method TEXT NOT NULL,
  phone_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  provider_transaction_id TEXT,
  checkout_url TEXT,
  failure_reason TEXT,
  admin_bypass BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2. Create the 4 MISSING payment tables (fixes 404 PGRST205 errors)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.artist_memberships (
  user_id TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT,
  plan_id TEXT NOT NULL DEFAULT 'artist_1y_250',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired', 'revoked', 'pending')),
  amount_paid_zmw NUMERIC(12, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_reference TEXT,
  provider_transaction_id TEXT,
  free_uploads_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  free_promotion_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  free_artworks_total INTEGER NOT NULL DEFAULT 3,
  free_artworks_used INTEGER NOT NULL DEFAULT 0,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.membership_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL,
  user_email TEXT,
  display_name TEXT,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 250.00,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_method TEXT NOT NULL DEFAULT 'Mobile Money',
  phone_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'insufficient_funds', 'declined', 'cancelled', 'timeout', 'failed')),
  provider_transaction_id TEXT,
  failure_reason TEXT,
  status_message TEXT,
  verified_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contribution_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference TEXT UNIQUE NOT NULL,
  user_id TEXT,
  supporter_name TEXT NOT NULL DEFAULT 'Supporter',
  supporter_email TEXT,
  message TEXT,
  country_code TEXT NOT NULL DEFAULT 'ZM',
  country_name TEXT NOT NULL DEFAULT 'Zambia',
  currency TEXT NOT NULL DEFAULT 'ZMW',
  local_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  amount_zmw NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'Mobile Money',
  phone_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'insufficient_funds', 'declined', 'cancelled', 'timeout', 'failed')),
  provider_transaction_id TEXT,
  failure_reason TEXT,
  status_message TEXT,
  verified_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.award_vote_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference TEXT UNIQUE NOT NULL,
  user_id TEXT,
  user_email TEXT,
  campaign_id TEXT,
  category_id TEXT,
  nominee_id TEXT,
  vote_quantity INTEGER NOT NULL DEFAULT 1,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_method TEXT NOT NULL DEFAULT 'Mobile Money',
  phone_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'insufficient_funds', 'declined', 'cancelled', 'timeout', 'failed')),
  fulfilled BOOLEAN NOT NULL DEFAULT FALSE,
  provider_transaction_id TEXT,
  failure_reason TEXT,
  verified_at TIMESTAMPTZ,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 3. Performance Indexes
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_lipila_txs_user_id ON public.lipila_transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_lipila_txs_status ON public.lipila_transactions (status);
CREATE INDEX IF NOT EXISTS idx_lipila_txs_type ON public.lipila_transactions (upload_type);
CREATE INDEX IF NOT EXISTS idx_lipila_txs_updated_at ON public.lipila_transactions (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_artist_memberships_status ON public.artist_memberships (status);
CREATE INDEX IF NOT EXISTS idx_artist_memberships_expires ON public.artist_memberships (expires_at);

CREATE INDEX IF NOT EXISTS idx_membership_txs_user_id ON public.membership_transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_membership_txs_status ON public.membership_transactions (status);
CREATE INDEX IF NOT EXISTS idx_membership_txs_created ON public.membership_transactions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contribution_txs_user_id ON public.contribution_transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_contribution_txs_status ON public.contribution_transactions (status);
CREATE INDEX IF NOT EXISTS idx_contribution_txs_created ON public.contribution_transactions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_award_vote_txs_nominee ON public.award_vote_transactions (nominee_id);
CREATE INDEX IF NOT EXISTS idx_award_vote_txs_campaign ON public.award_vote_transactions (campaign_id);
CREATE INDEX IF NOT EXISTS idx_award_vote_txs_status ON public.award_vote_transactions (status);
CREATE INDEX IF NOT EXISTS idx_award_vote_txs_created ON public.award_vote_transactions (created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. Row Level Security (RLS)
--    - Artists/users can ONLY read their own payment records.
--    - Verified Zedvevo admins have full access.
--    - Non-admin browser clients CANNOT insert, update, or forge paid status.
--    - Backend server with SUPABASE_SERVICE_ROLE_KEY bypasses RLS safely.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  payment_tables TEXT[] := ARRAY[
    'lipila_transactions',
    'routenote_access',
    'routenote_transactions',
    'album_payment_transactions',
    'artist_memberships',
    'membership_transactions',
    'contribution_transactions',
    'award_vote_transactions'
  ];
  admin_check TEXT := 'lower(auth.jwt() ->> ''email'') in (''songiezkuchalo@gmail.com'',''topkuchalo@gmail.com'',''aluyetaxizambia@gmail.com'',''bantuplayservice@gmail.com'',''zedvevopro@gmail.com'')';
BEGIN
  FOREACH t IN ARRAY payment_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);

    EXECUTE format('DROP POLICY IF EXISTS "zedvevo_%s_select_own" ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY "zedvevo_%s_select_own" ON public.%I FOR SELECT TO authenticated USING (auth.uid()::text = user_id);',
      t, t
    );

    EXECUTE format('DROP POLICY IF EXISTS "zedvevo_%s_admin_all" ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY "zedvevo_%s_admin_all" ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s);',
      t, t, admin_check, admin_check
    );

    EXECUTE format('DROP POLICY IF EXISTS "zedvevo_%s_no_anon_write" ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY "zedvevo_%s_no_anon_write" ON public.%I FOR INSERT TO anon WITH CHECK (FALSE);',
      t, t
    );

    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', t);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Backfill ALL existing payment records from public.app_settings into SQL tables
--    (Safe & idempotent via ON CONFLICT DO NOTHING)
-- -----------------------------------------------------------------------------

-- 5a) Upload Lipila transactions (app_settings.lipila_upload_txs -> lipila_transactions)
INSERT INTO public.lipila_transactions (
  id, payment_reference, provider_transaction_id, user_id, user_email,
  upload_id, upload_type, title, amount, currency, payment_method, phone_number,
  status, workflow_status, failure_reason, payload, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'userId', ''),
  NULLIF(val->>'userEmail', ''),
  NULLIF(val->>'uploadId', ''),
  COALESCE(NULLIF(val->>'uploadType', ''), 'song'),
  NULLIF(val->>'title', ''),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 0),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  NULLIF(val->>'paymentMethod', ''),
  NULLIF(val->>'phoneNumber', ''),
  COALESCE(NULLIF(val->>'status', ''), 'pending'),
  COALESCE(NULLIF(val->>'workflowStatus', ''), 'PENDING_PAYMENT'),
  NULLIF(val->>'failureReason', ''),
  val,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'transactions', '{}'::jsonb)) AS t(key, val)
WHERE id = 'lipila_upload_txs'
ON CONFLICT (id) DO NOTHING;

-- 5b) RouteNote transactions (app_settings.routenote_transactions_v1 -> routenote_transactions + lipila_transactions)
INSERT INTO public.routenote_transactions (
  payment_reference, user_id, artist_id, user_email, display_name,
  purpose, description, amount, currency, payment_method, phone_number,
  status, provider_transaction_id, checkout_url, failure_reason, status_message,
  verified_at, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  COALESCE(NULLIF(val->>'userId', ''), ''),
  COALESCE(NULLIF(val->>'artistId', ''), NULLIF(val->>'userId', ''), ''),
  NULLIF(val->>'userEmail', ''),
  NULLIF(val->>'displayName', ''),
  COALESCE(NULLIF(val->>'purpose', ''), 'routenote_permanent_access'),
  COALESCE(NULLIF(val->>'description', ''), 'Zedvevo RouteNote Permanent Distribution Access'),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 150),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  COALESCE(NULLIF(val->>'paymentMethod', ''), 'Mobile Money'),
  NULLIF(val->>'phoneNumber', ''),
  CASE
    WHEN val->>'status' IN ('pending','paid','insufficient_funds','declined','cancelled','timeout','failed')
    THEN val->>'status'
    ELSE 'pending'
  END,
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'checkoutUrl', ''),
  NULLIF(val->>'failureReason', ''),
  NULLIF(val->>'statusMessage', ''),
  CASE WHEN NULLIF(val->>'verifiedAt', '') IS NOT NULL THEN (val->>'verifiedAt')::timestamptz ELSE NULL END,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'transactions', '{}'::jsonb)) AS t(key, val)
WHERE id = 'routenote_transactions_v1'
ON CONFLICT (payment_reference) DO NOTHING;

INSERT INTO public.lipila_transactions (
  id, payment_reference, provider_transaction_id, user_id, user_email,
  upload_id, upload_type, title, amount, currency, payment_method, phone_number,
  status, workflow_status, failure_reason, payload, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'userId', ''),
  NULLIF(val->>'userEmail', ''),
  'routenote_access',
  'routenote_access',
  'Music Distribution Access · ' || COALESCE(NULLIF(val->>'displayName', ''), NULLIF(val->>'userEmail', ''), 'Artist'),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 150),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  NULLIF(val->>'paymentMethod', ''),
  NULLIF(val->>'phoneNumber', ''),
  COALESCE(NULLIF(val->>'status', ''), 'pending'),
  CASE WHEN val->>'status' = 'paid' THEN 'UPLOAD_COMPLETED' WHEN val->>'status' = 'pending' THEN 'PENDING_PAYMENT' ELSE 'PAYMENT_FAILED' END,
  NULLIF(val->>'failureReason', ''),
  val,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'transactions', '{}'::jsonb)) AS t(key, val)
WHERE id = 'routenote_transactions_v1'
ON CONFLICT (id) DO NOTHING;

-- 5c) Album payment transactions (app_settings.album_payment_transactions_v1 -> album_payment_transactions + lipila_transactions)
INSERT INTO public.album_payment_transactions (
  payment_reference, album_id, user_id, user_email, artist_name, album_title,
  album_type, track_count, amount, currency, payment_method, phone_number,
  status, provider_transaction_id, checkout_url, failure_reason, admin_bypass,
  verified_at, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  COALESCE(NULLIF(val->>'albumId', ''), ''),
  COALESCE(NULLIF(val->>'userId', ''), ''),
  NULLIF(val->>'userEmail', ''),
  NULLIF(val->>'artistName', ''),
  NULLIF(val->>'albumTitle', ''),
  COALESCE(NULLIF(val->>'albumType', ''), 'Full Album'),
  COALESCE(NULLIF(val->>'trackCount', '')::integer, 0),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 0),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  COALESCE(NULLIF(val->>'paymentMethod', ''), 'Mobile Money'),
  NULLIF(val->>'phoneNumber', ''),
  COALESCE(NULLIF(val->>'status', ''), 'pending'),
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'checkoutUrl', ''),
  NULLIF(val->>'failureReason', ''),
  COALESCE((val->>'adminBypass')::boolean, FALSE),
  CASE WHEN NULLIF(val->>'verifiedAt', '') IS NOT NULL THEN (val->>'verifiedAt')::timestamptz ELSE NULL END,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'value', '{}'::jsonb)) AS t(key, val)
WHERE id = 'album_payment_transactions_v1'
ON CONFLICT (payment_reference) DO NOTHING;

INSERT INTO public.lipila_transactions (
  id, payment_reference, provider_transaction_id, user_id, user_email,
  upload_id, upload_type, title, amount, currency, payment_method, phone_number,
  status, workflow_status, failure_reason, payload, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'userId', ''),
  NULLIF(val->>'userEmail', ''),
  COALESCE(NULLIF(val->>'albumId', ''), 'album_upload'),
  'album',
  'Album · ' || COALESCE(NULLIF(val->>'albumTitle', ''), 'Untitled'),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 0),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  NULLIF(val->>'paymentMethod', ''),
  NULLIF(val->>'phoneNumber', ''),
  CASE WHEN val->>'status' = 'admin_free' THEN 'paid' ELSE COALESCE(NULLIF(val->>'status', ''), 'pending') END,
  CASE WHEN val->>'status' IN ('paid', 'admin_free') THEN 'UPLOAD_COMPLETED' WHEN val->>'status' = 'pending' THEN 'PENDING_PAYMENT' ELSE 'PAYMENT_FAILED' END,
  NULLIF(val->>'failureReason', ''),
  val,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'value', '{}'::jsonb)) AS t(key, val)
WHERE id = 'album_payment_transactions_v1'
ON CONFLICT (id) DO NOTHING;

-- 5d) Award vote transactions (app_settings.award_vote_txs -> award_vote_transactions + lipila_transactions)
INSERT INTO public.award_vote_transactions (
  payment_reference, user_id, user_email, campaign_id, category_id, nominee_id,
  vote_quantity, amount, currency, payment_method, phone_number,
  status, fulfilled, provider_transaction_id, failure_reason, verified_at, payload,
  created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  NULLIF(val->>'userId', ''),
  NULLIF(val->>'userEmail', ''),
  NULLIF(val->>'campaignId', ''),
  NULLIF(val->>'categoryId', ''),
  NULLIF(val->>'nomineeId', ''),
  GREATEST(1, COALESCE(NULLIF(val->>'voteQuantity', '')::integer, 1)),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 0),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  COALESCE(NULLIF(val->>'paymentMethod', ''), NULLIF(val->>'method', ''), 'Mobile Money'),
  NULLIF(val->>'phoneNumber', ''),
  CASE
    WHEN val->>'status' IN ('pending','paid','insufficient_funds','declined','cancelled','timeout','failed')
    THEN val->>'status'
    ELSE 'pending'
  END,
  COALESCE((val->>'fulfilled')::boolean, FALSE),
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'failureReason', ''),
  CASE WHEN NULLIF(val->>'verifiedAt', '') IS NOT NULL THEN (val->>'verifiedAt')::timestamptz ELSE NULL END,
  val,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'txs', '{}'::jsonb)) AS t(key, val)
WHERE id = 'award_vote_txs'
ON CONFLICT (payment_reference) DO NOTHING;

INSERT INTO public.lipila_transactions (
  id, payment_reference, provider_transaction_id, user_id, user_email,
  upload_id, upload_type, title, amount, currency, payment_method, phone_number,
  status, workflow_status, failure_reason, payload, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'userId', ''),
  NULLIF(val->>'userEmail', ''),
  NULLIF(val->>'nomineeId', ''),
  'award_vote',
  'Award Vote · ' || COALESCE(NULLIF(val->>'nomineeName', ''), NULLIF(val->>'nomineeId', ''), 'Nominee'),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 0),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  COALESCE(NULLIF(val->>'paymentMethod', ''), NULLIF(val->>'method', ''), 'Mobile Money'),
  NULLIF(val->>'phoneNumber', ''),
  COALESCE(NULLIF(val->>'status', ''), 'pending'),
  CASE WHEN val->>'status' = 'paid' THEN 'UPLOAD_COMPLETED' WHEN val->>'status' = 'pending' THEN 'PENDING_PAYMENT' ELSE 'PAYMENT_FAILED' END,
  NULLIF(val->>'failureReason', ''),
  val,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'txs', '{}'::jsonb)) AS t(key, val)
WHERE id = 'award_vote_txs'
ON CONFLICT (id) DO NOTHING;

-- 5e) Artist memberships & transactions (if present in app_settings)
INSERT INTO public.artist_memberships (
  user_id, email, display_name, plan_id, status, amount_paid_zmw, currency,
  payment_reference, provider_transaction_id, free_uploads_enabled, free_promotion_enabled,
  free_artworks_total, free_artworks_used, activated_at, expires_at, payload, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'userId', ''), key),
  NULLIF(val->>'email', ''),
  NULLIF(val->>'displayName', ''),
  COALESCE(NULLIF(val->>'plan', ''), NULLIF(val->>'planId', ''), 'annual_k250'),
  CASE WHEN val->>'status' IN ('active','expired','revoked','pending') THEN val->>'status' ELSE 'active' END,
  COALESCE(NULLIF(val->>'amountPaidZmw', '')::numeric, 0),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  NULLIF(val->>'paymentReference', ''),
  NULLIF(val->>'providerTransactionId', ''),
  COALESCE((val->>'freeUploadsEnabled')::boolean, TRUE),
  COALESCE((val->>'freePromotionEnabled')::boolean, TRUE),
  COALESCE(NULLIF(val->>'freeArtworksTotal', '')::integer, 3),
  COALESCE(NULLIF(val->>'freeArtworksUsed', '')::integer, 0),
  COALESCE(NULLIF(val->>'startedAt', '')::timestamptz, NULLIF(val->>'activatedAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'expiresAt', '')::timestamptz, NOW() + INTERVAL '365 days'),
  val,
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'memberships', '{}'::jsonb)) AS t(key, val)
WHERE id = 'artist_memberships_v1'
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.membership_transactions (
  payment_reference, user_id, user_email, display_name, amount, currency,
  payment_method, phone_number, status, provider_transaction_id, failure_reason,
  status_message, verified_at, payload, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  COALESCE(NULLIF(val->>'userId', ''), ''),
  NULLIF(val->>'email', ''),
  NULLIF(val->>'displayName', ''),
  COALESCE(NULLIF(val->>'amount', '')::numeric, 250),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  COALESCE(NULLIF(val->>'method', ''), 'Mobile Money'),
  NULLIF(val->>'phoneNumber', ''),
  CASE
    WHEN val->>'status' IN ('pending','paid','insufficient_funds','declined','cancelled','timeout','failed')
    THEN val->>'status'
    ELSE 'pending'
  END,
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'failureReason', ''),
  NULLIF(val->>'statusMessage', ''),
  CASE WHEN NULLIF(val->>'verifiedAt', '') IS NOT NULL THEN (val->>'verifiedAt')::timestamptz ELSE NULL END,
  val,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'transactions', '{}'::jsonb)) AS t(key, val)
WHERE id = 'membership_transactions_v1'
ON CONFLICT (payment_reference) DO NOTHING;

-- 5f) Contribution transactions (if present in app_settings)
INSERT INTO public.contribution_transactions (
  payment_reference, user_id, supporter_name, supporter_email, message,
  country_code, country_name, currency, local_amount, amount_zmw,
  payment_method, phone_number, status, provider_transaction_id,
  failure_reason, status_message, verified_at, payload, created_at, updated_at
)
SELECT
  COALESCE(NULLIF(val->>'paymentReference', ''), key),
  NULLIF(val->>'userId', ''),
  COALESCE(NULLIF(val->>'supporterName', ''), 'Supporter'),
  NULLIF(val->>'supporterEmail', ''),
  NULLIF(val->>'message', ''),
  COALESCE(NULLIF(val->>'countryCode', ''), 'ZM'),
  COALESCE(NULLIF(val->>'countryName', ''), 'Zambia'),
  COALESCE(NULLIF(val->>'currency', ''), 'ZMW'),
  COALESCE(NULLIF(val->>'localAmount', '')::numeric, 0),
  COALESCE(NULLIF(val->>'amountZmw', '')::numeric, 0),
  COALESCE(NULLIF(val->>'method', ''), 'Mobile Money'),
  NULLIF(val->>'phoneNumber', ''),
  CASE
    WHEN val->>'status' IN ('pending','paid','insufficient_funds','declined','cancelled','timeout','failed')
    THEN val->>'status'
    ELSE 'pending'
  END,
  NULLIF(val->>'providerTransactionId', ''),
  NULLIF(val->>'failureReason', ''),
  NULLIF(val->>'statusMessage', ''),
  CASE WHEN NULLIF(val->>'verifiedAt', '') IS NOT NULL THEN (val->>'verifiedAt')::timestamptz ELSE NULL END,
  val,
  COALESCE(NULLIF(val->>'createdAt', '')::timestamptz, NOW()),
  COALESCE(NULLIF(val->>'updatedAt', '')::timestamptz, NOW())
FROM public.app_settings,
     jsonb_each(COALESCE(payload->'transactions', '{}'::jsonb)) AS t(key, val)
WHERE id = 'contributions_ledger_v1'
ON CONFLICT (payment_reference) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6. Verification summary (shows row counts for every payment table)
-- -----------------------------------------------------------------------------
SELECT 'lipila_transactions'        AS table_name, COUNT(*) AS rows FROM public.lipila_transactions
UNION ALL SELECT 'routenote_transactions',     COUNT(*) FROM public.routenote_transactions
UNION ALL SELECT 'routenote_access',           COUNT(*) FROM public.routenote_access
UNION ALL SELECT 'album_payment_transactions', COUNT(*) FROM public.album_payment_transactions
UNION ALL SELECT 'artist_memberships',         COUNT(*) FROM public.artist_memberships
UNION ALL SELECT 'membership_transactions',    COUNT(*) FROM public.membership_transactions
UNION ALL SELECT 'contribution_transactions',  COUNT(*) FROM public.contribution_transactions
UNION ALL SELECT 'award_vote_transactions',    COUNT(*) FROM public.award_vote_transactions
ORDER BY table_name;
