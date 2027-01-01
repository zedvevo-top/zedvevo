import { auth } from '../lib/supabaseAuthCompat';
import { getSupabaseAccessToken } from '../lib/supabase';

async function getAdminHeaders(): Promise<Record<string, string>> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator sign-in required.');
  const token = await user.getIdToken();
  const sbToken = await getSupabaseAccessToken().catch(() => null);
  return {
    Authorization: `Bearer ${token}`,
    ...(sbToken ? { 'X-Supabase-Access-Token': sbToken } : {}),
  };
}

export async function fetchSeoOverviewApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/overview', { headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to load SEO Center overview.');
  return data;
}

export async function fetchGoogleSeoAuthUrlApi(): Promise<{ url: string; redirectUri: string }> {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/auth/google-seo/url', { headers, credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) throw new Error(data.error || 'Google OAuth is not configured on the server.');
  return data;
}

export async function disconnectGoogleSeoApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/google/disconnect', { method: 'POST', headers });
  if (!res.ok) throw new Error('Failed to disconnect Google account.');
  return res.json();
}

export async function requestGoogleTxtTokenApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/google/request-txt-token', { method: 'POST', headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not request Google DNS_TXT verification token.');
  return data;
}

export async function verifyGoogleDomainApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/google/verify-domain', { method: 'POST', headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Google ownership verification failed.');
  return data;
}

export async function saveVercelSeoConfigApi(payload: {
  vercelAccessToken?: string;
  vercelTeamId?: string;
  vercelProjectId?: string;
}) {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/vercel/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to save Vercel DNS configuration.');
  return data;
}

export async function testVercelSeoConnectionApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/vercel/test', { method: 'POST', headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Vercel DNS connection test failed.');
  return data;
}

export async function disconnectVercelSeoApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/vercel/disconnect', { method: 'POST', headers });
  if (!res.ok) throw new Error('Failed to disconnect Vercel token.');
  return res.json();
}

export async function fetchVercelDnsRecordsApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/vercel/records', { headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to retrieve Vercel DNS records.');
  return data;
}

export async function createVercelTxtRecordApi(value: string, confirmed: boolean) {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/vercel/create-txt-record', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ value, confirmed }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Could not create TXT record on Vercel DNS.') as Error & { manualInstructions?: string };
    err.manualInstructions = data.manualInstructions;
    throw err;
  }
  return data;
}

export async function lookupPublicDnsTxtApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/dns/lookup', { method: 'POST', headers });
  return res.json();
}

export async function rebuildSitemapsApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/sitemaps/rebuild', { method: 'POST', headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to rebuild sitemaps.');
  return data;
}

export async function submitSitemapToGoogleApi(sitemapUrl?: string) {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/sitemaps/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ sitemapUrl }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to submit sitemap to Google Search Console.');
  return data;
}

export async function fetchGoogleSitemapsStatusApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/sitemaps/google-status', { headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Unable to fetch Google sitemap status.');
  return data;
}

export async function fetchSearchAnalyticsApi(params: { days: number; country?: string }) {
  const headers = await getAdminHeaders();
  const qs = new URLSearchParams({ days: String(params.days) });
  if (params.country) qs.set('country', params.country);
  const res = await fetch(`/api/admin/seo/analytics?${qs.toString()}`, { headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Search Analytics data unavailable.');
  return data;
}

export async function inspectGoogleUrlApi(url: string, contentType = 'page') {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/inspect-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ url, contentType }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'URL inspection failed.');
  return data;
}

export async function runSeoAuditApi() {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/audit/run', { method: 'POST', headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'SEO audit failed.');
  return data;
}

export async function saveSeoSettingsApi(payload: {
  autoSitemapResubmit?: boolean;
  autoDiscoveryEnabled?: boolean;
  inspectionRateLimitPerMin?: number;
  seoMetaTitle?: string;
  seoMetaDescription?: string;
  seoKeywords?: string;
  appName?: string;
}) {
  const headers = await getAdminHeaders();
  const res = await fetch('/api/admin/seo/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not update SEO settings.');
  return data;
}
