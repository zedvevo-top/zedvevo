-- =============================================================================
-- Zedvevo RouteNote Distribution Access Portal — Additive Migration
-- Safe to run multiple times (idempotent). Does NOT modify or drop existing tables.
-- =============================================================================

-- 1. Permanent RouteNote Access Entitlements (one row per artist account)
CREATE TABLE IF NOT EXISTS public.routenote_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  artist_id TEXT NOT NULL,
  payment_id UUID,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 150.00,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  payment_reference TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'cancelled', 'timeout', 'admin_grant')),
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT routenote_access_unique_user UNIQUE (user_id),
  CONSTRAINT routenote_access_unique_artist UNIQUE (artist_id),
  CONSTRAINT routenote_access_unique_reference UNIQUE (payment_reference)
);

-- 2. RouteNote Payment Transactions Ledger (supports retries, failed/pending tracking)
CREATE TABLE IF NOT EXISTS public.routenote_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_reference TEXT NOT NULL,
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
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'insufficient_funds', 'declined', 'cancelled', 'timeout', 'failed')),
  provider_transaction_id TEXT,
  checkout_url TEXT,
  failure_reason TEXT,
  status_message TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT routenote_transactions_unique_reference UNIQUE (payment_reference)
);

CREATE INDEX IF NOT EXISTS idx_routenote_access_user_id ON public.routenote_access (user_id);
CREATE INDEX IF NOT EXISTS idx_routenote_access_artist_id ON public.routenote_access (artist_id);
CREATE INDEX IF NOT EXISTS idx_routenote_access_granted ON public.routenote_access (access_granted);
CREATE INDEX IF NOT EXISTS idx_routenote_txs_user_id ON public.routenote_transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_routenote_txs_status ON public.routenote_transactions (status);
CREATE INDEX IF NOT EXISTS idx_routenote_txs_created_at ON public.routenote_transactions (created_at DESC);

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.set_routenote_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_routenote_access_updated_at ON public.routenote_access;
CREATE TRIGGER trg_routenote_access_updated_at
  BEFORE UPDATE ON public.routenote_access
  FOR EACH ROW EXECUTE FUNCTION public.set_routenote_updated_at();

DROP TRIGGER IF EXISTS trg_routenote_txs_updated_at ON public.routenote_transactions;
CREATE TRIGGER trg_routenote_txs_updated_at
  BEFORE UPDATE ON public.routenote_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_routenote_updated_at();

-- =============================================================================
-- Row Level Security (RLS)
-- Artists can ONLY read their own entitlement and transactions.
-- Artists CANNOT insert, update, or delete payment statuses or grant access.
-- All mutations happen exclusively through verified server-side operations
-- using the Supabase secret / service-role key.
-- =============================================================================
ALTER TABLE public.routenote_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routenote_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "routenote_access_artist_select_own" ON public.routenote_access;
CREATE POLICY "routenote_access_artist_select_own"
  ON public.routenote_access
  FOR SELECT
  USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "routenote_access_deny_client_writes" ON public.routenote_access;
CREATE POLICY "routenote_access_deny_client_writes"
  ON public.routenote_access
  FOR ALL
  TO authenticated, anon
  USING (FALSE)
  WITH CHECK (FALSE);

-- Re-create SELECT policy for authenticated artists explicitly alongside admin read via service_role
DROP POLICY IF EXISTS "routenote_access_deny_client_writes" ON public.routenote_access;
DROP POLICY IF EXISTS "routenote_access_no_client_insert" ON public.routenote_access;
DROP POLICY IF EXISTS "routenote_access_no_client_update" ON public.routenote_access;
DROP POLICY IF EXISTS "routenote_access_no_client_delete" ON public.routenote_access;

CREATE POLICY "routenote_access_no_client_insert"
  ON public.routenote_access
  FOR INSERT
  TO authenticated, anon
  WITH CHECK (FALSE);

CREATE POLICY "routenote_access_no_client_update"
  ON public.routenote_access
  FOR UPDATE
  TO authenticated, anon
  USING (FALSE)
  WITH CHECK (FALSE);

CREATE POLICY "routenote_access_no_client_delete"
  ON public.routenote_access
  FOR DELETE
  TO authenticated, anon
  USING (FALSE);

DROP POLICY IF EXISTS "routenote_txs_artist_select_own" ON public.routenote_transactions;
CREATE POLICY "routenote_txs_artist_select_own"
  ON public.routenote_transactions
  FOR SELECT
  USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "routenote_txs_no_client_insert" ON public.routenote_transactions;
CREATE POLICY "routenote_txs_no_client_insert"
  ON public.routenote_transactions
  FOR INSERT
  TO authenticated, anon
  WITH CHECK (FALSE);

DROP POLICY IF EXISTS "routenote_txs_no_client_update" ON public.routenote_transactions;
CREATE POLICY "routenote_txs_no_client_update"
  ON public.routenote_transactions
  FOR UPDATE
  TO authenticated, anon
  USING (FALSE)
  WITH CHECK (FALSE);

DROP POLICY IF EXISTS "routenote_txs_no_client_delete" ON public.routenote_transactions;
CREATE POLICY "routenote_txs_no_client_delete"
  ON public.routenote_transactions
  FOR DELETE
  TO authenticated, anon
  USING (FALSE);
