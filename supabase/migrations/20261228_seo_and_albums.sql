-- Zedvevo SEO Center & Album Upload — Additive Production Migration
-- Safe to run multiple times (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).
-- Never deletes, resets, or alters existing production rows.

-- 1. SEO Center Configuration & Encrypted Tokens
CREATE TABLE IF NOT EXISTS public.seo_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  site_domain TEXT NOT NULL DEFAULT 'zedvevo.xyz',
  gsc_property TEXT NOT NULL DEFAULT 'sc-domain:zedvevo.xyz',
  site_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  verification_token TEXT,
  auto_sitemap_resubmit BOOLEAN NOT NULL DEFAULT TRUE,
  auto_discovery_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  inspection_rate_limit_per_min INTEGER NOT NULL DEFAULT 10,
  vercel_project_id TEXT,
  vercel_team_id TEXT,
  vercel_connected BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.seo_oauth_tokens (
  provider TEXT PRIMARY KEY,
  account_email TEXT,
  encrypted_access_token TEXT,
  encrypted_refresh_token TEXT,
  scopes TEXT,
  expires_at TIMESTAMPTZ,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.seo_dns_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  domain TEXT NOT NULL,
  record_type TEXT NOT NULL,
  record_name TEXT NOT NULL,
  record_value TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  vercel_record_id TEXT,
  error_message TEXT,
  admin_user_id TEXT,
  admin_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.seo_sitemap_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sitemap_url TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  url_count INTEGER NOT NULL DEFAULT 0,
  details TEXT,
  admin_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.seo_url_inspections (
  url TEXT PRIMARY KEY,
  content_type TEXT,
  verdict TEXT,
  coverage_state TEXT,
  google_canonical TEXT,
  user_canonical TEXT,
  last_crawl_time TIMESTAMPTZ,
  robots_txt_state TEXT,
  page_fetch_state TEXT,
  indexing_state TEXT,
  inspected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.seo_audit_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  score INTEGER NOT NULL DEFAULT 0,
  total_issues INTEGER NOT NULL DEFAULT 0,
  critical_count INTEGER NOT NULL DEFAULT 0,
  warning_count INTEGER NOT NULL DEFAULT 0,
  info_count INTEGER NOT NULL DEFAULT 0,
  issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.seo_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  details TEXT,
  actor_id TEXT,
  actor_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Album Upload Feature (Additive extensions)
CREATE TABLE IF NOT EXISTS public.album_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  album_id TEXT NOT NULL,
  track_id TEXT,
  track_number INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  audio_url TEXT NOT NULL,
  duration TEXT,
  duration_sec INTEGER DEFAULT 0,
  featured_artists TEXT,
  producer_credits TEXT,
  artist_id TEXT NOT NULL,
  plays BIGINT NOT NULL DEFAULT 0,
  downloads BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_album_tracks_album_id ON public.album_tracks(album_id, track_number);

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
  amount NUMERIC(12, 2) NOT NULL DEFAULT 75,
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

CREATE INDEX IF NOT EXISTS idx_album_tx_user_id ON public.album_payment_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_album_tx_album_id ON public.album_payment_transactions(album_id);
CREATE INDEX IF NOT EXISTS idx_album_tx_status ON public.album_payment_transactions(status);

-- Enable Row Level Security on all new tables
ALTER TABLE public.seo_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_oauth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_dns_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_sitemap_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_url_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_audit_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_payment_transactions ENABLE ROW LEVEL SECURITY;

-- Note: Service-role backend bypasses RLS. Client/anon access is strictly locked down on SEO tables & private payment logs.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'album_tracks' AND policyname = 'album_tracks_public_read'
  ) THEN
    CREATE POLICY album_tracks_public_read ON public.album_tracks FOR SELECT USING (TRUE);
  END IF;
END $$;
