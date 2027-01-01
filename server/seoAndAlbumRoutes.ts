import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  SEO_GSC_PROPERTY,
  SEO_OAUTH_STATE_COOKIE,
  SEO_SITE_URL,
  appendSeoActivity,
  buildGoogleSeoAuthorizeUrl,
  buildRobotsTxt,
  consumeGoogleSeoAuthState,
  createGoogleSeoAuthState,
  createVercelGoogleTxtRecord,
  disconnectGoogleSeo,
  exchangeGoogleSeoCode,
  generateAllSitemaps,
  getDiscoveryQueue,
  getEffectiveVercelConfig,
  getGoogleSeoOAuthEnv,
  getLatestSeoAudit,
  getSeoActivityLogs,
  getSeoConfig,
  getSeoDnsLogs,
  getSeoInspections,
  getSeoOAuthRecord,
  getSeoSitemapLogs,
  inspectGoogleUrl,
  invalidateSitemapCache,
  listGoogleSitemaps,
  listVercelDnsRecords,
  lookupPublicDnsTxt,
  notifySeoContentPublished,
  querySearchAnalytics,
  requestGoogleDnsTxtToken,
  runRealSeoAudit,
  saveSeoConfig,
  submitSitemapToGoogle,
  testVercelConnection,
  verifyGoogleDomainOwnership,
} from './seoCenterService.ts';
import { encryptSecret } from './seoEncryption.ts';
import {
  ALBUM_CURRENCY,
  ALBUM_UPLOAD_FEE_ZMW,
  getAdminAlbumSummary,
  getAlbumPaymentTx,
  listAlbumPaymentTxs,
  publishPaidOrAdminAlbumToSupabase,
  saveAlbumPaymentTx,
  slugifyAlbumTitle,
  type AlbumPaymentStatus,
  type AlbumTrackDraft,
  type AlbumType,
} from './albumPaymentsService.ts';
import {
  fetchExistingSupabasePayload,
  listSupabaseRows,
  pushBatchToSupabase,
  resolveReadClient,
  resolveWriteClient,
} from './supabaseService.ts';
import { initiateLipilaCardCheckout } from './activityAndPayments.ts';

interface AuthReq extends Request {
  uid?: string;
  userEmail?: string;
  isAdmin?: boolean;
}

export interface SeoAndAlbumRouteDeps {
  requireFirebaseAuth: (req: Request, res: Response, next: NextFunction) => void;
  isVerifiedAdminRequest: (req: AuthReq) => boolean;
  extractSupabaseToken: (req: Request) => string | undefined;
  safeAsync: (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => void;
  getEffectiveLipilaConfig: () => {
    enabled: boolean;
    apiUrl: string;
    apiKey: string;
    apiSecret?: string;
    merchantId?: string;
    merchantChatId?: string;
    webhookUrl?: string;
  };
  queryLipilaGatewayTransaction: (
    referenceId: string,
    expectedAmount: number,
    providerTxId?: string
  ) => Promise<{
    ok: boolean;
    status: string;
    amount: number;
    currency: string;
    providerTransactionId?: string;
    message?: string;
    httpStatus?: number;
    hasExplicitAmount?: boolean;
    hasExplicitCurrency?: boolean;
    hasExplicitStatus?: boolean;
  }>;
  normalizeZambianMobile: (raw: string) => string | null;
  mapMethodToLipilaType: (method: string) => string;
  classifyLipilaGatewayStatus: (status: unknown, msg?: string, opts?: { httpStatus?: number }) => string;
  extractLipilaErrorDetail: (data: Record<string, unknown>, fallback?: string) => string;
  sendWebPushToTopic: (topic: string, payload: { title: string; body: string; url: string; category: 'payment' | 'song'; tag?: string }) => Promise<unknown>;
  recordServerActivityLog: (entry: Record<string, unknown>) => Promise<unknown>;
  getDynamicUploadPricing: (sbToken?: string, forceRefresh?: boolean) => Promise<{
    songPublishFeeZmw: number;
    videoPublishFeeZmw: number;
    albumPublishFeeZmw: number;
    distributionFeeZmw: number;
    annualPlanFeeZmw: number;
    requireUploadFee: boolean;
    effectiveSongFeeZmw: number;
    effectiveVideoFeeZmw: number;
    effectiveAlbumFeeZmw: number;
  }>;
  broadcastRealtimeEvent?: (ev: {
    table: 'app_settings' | 'music_tracks' | 'albums' | 'videos';
    eventType: 'INSERT' | 'UPDATE' | 'DELETE' | 'REFRESH';
    id: string;
    record?: Record<string, unknown> | null;
  }) => void;
  invalidatePublicCatalogCache?: () => void;
}

function parseSingleCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

function renderGoogleCallbackHtml(success: boolean, message: string): string {
  const payload = success
    ? { type: 'ZEDVEVO_GOOGLE_SEO_SUCCESS', message }
    : { type: 'ZEDVEVO_GOOGLE_SEO_ERROR', error: message };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeText = message.replace(/[<>&]/g, '');
  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Zedvevo Google SEO</title></head>
  <body style="font-family:system-ui,sans-serif;background:#071B3A;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <div>
      <h2 style="margin:0 0 8px;">${success ? 'Google Connected' : 'Connection Failed'}</h2>
      <p style="opacity:0.85;font-size:14px;">${safeText}</p>
      <p style="opacity:0.6;font-size:12px;">You can close this window.</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener) {
            window.opener.postMessage(msg, window.location.origin);
            setTimeout(function () { window.close(); }, 350);
          } else {
            window.location.href = '/admin';
          }
        } catch (e) {}
      })();
    </script>
  </body>
</html>`;
}

export function registerSeoAndAlbumRoutes(app: Express, deps: SeoAndAlbumRouteDeps): void {
  const requireAdmin = (req: AuthReq, res: Response): boolean => {
    if (!req.uid || !deps.isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Authorized administrator access required.' });
      return false;
    }
    return true;
  };

  const emitSeoRealtime = (action: string, detail?: Record<string, unknown>) => {
    deps.broadcastRealtimeEvent?.({
      table: 'app_settings',
      eventType: 'UPDATE',
      id: 'seo_center_live',
      record: {
        id: 'seo_center_live',
        action,
        updatedAt: new Date().toISOString(),
        ...(detail || {}),
      },
    });
  };

  // =========================================================================
  // 1. PUBLIC ROBOTS.TXT & DYNAMIC XML SITEMAPS
  // =========================================================================
  app.get('/robots.txt', (_req: Request, res: Response) => {
    res
      .status(200)
      .set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      })
      .send(buildRobotsTxt());
  });

  app.get(
    ['/sitemap.xml', '/sitemap-index.xml'],
    deps.safeAsync(async (req: Request, res: Response) => {
      const key = req.path === '/sitemap-index.xml' ? 'sitemap-index.xml' : 'sitemap.xml';
      const { files } = await generateAllSitemaps(false);
      const xml = files[key] || files['sitemap.xml'];
      res
        .status(200)
        .set({
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        })
        .send(xml);
    })
  );

  app.get(
    '/sitemaps/:name',
    deps.safeAsync(async (req: Request, res: Response) => {
      const name = String(req.params.name || '').trim();
      const allowed = new Set([
        'songs.xml',
        'artists.xml',
        'videos.xml',
        'albums.xml',
        'podcasts.xml',
        'articles.xml',
        'public-posts.xml',
        'awards.xml',
      ]);
      if (!allowed.has(name)) {
        res.status(404).type('text/plain').send('Sitemap not found.');
        return;
      }
      const { files } = await generateAllSitemaps(false);
      const xml = files[name];
      if (!xml) {
        res.status(404).type('text/plain').send('Sitemap not available.');
        return;
      }
      res
        .status(200)
        .set({
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        })
        .send(xml);
    })
  );

  // =========================================================================
  // 2. GOOGLE OAUTH 2.0 (SERVER-SIDE AUTHORIZATION CODE FLOW)
  // =========================================================================
  app.get(
    '/api/auth/google-seo/url',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const env = getGoogleSeoOAuthEnv();
      if (!env.configured) {
        res.status(400).json({
          configured: false,
          redirectUri: env.redirectUri,
          error: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server environment variables first.',
        });
        return;
      }
      const { state, nonce } = createGoogleSeoAuthState(
        req.uid || 'admin',
        req.userEmail || 'admin',
        env.redirectUri
      );
      const url = buildGoogleSeoAuthorizeUrl(state, env.redirectUri);
      if (!url) {
        res.status(500).json({ error: 'Unable to construct Google authorization URL.' });
        return;
      }
      res.cookie(SEO_OAUTH_STATE_COOKIE, nonce, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/auth/google-seo/callback',
        maxAge: 10 * 60 * 1000,
      });
      res.json({ url, redirectUri: env.redirectUri });
    })
  );

  app.get(
    ['/auth/google-seo/callback', '/auth/google-seo/callback/'],
    deps.safeAsync(async (req: Request, res: Response) => {
      const errParam = typeof req.query.error === 'string' ? req.query.error : '';
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      const nonce = parseSingleCookie(req.headers.cookie, SEO_OAUTH_STATE_COOKIE);

      res.clearCookie(SEO_OAUTH_STATE_COOKIE, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/auth/google-seo/callback',
      });

      if (errParam) {
        res.status(400).type('html').send(renderGoogleCallbackHtml(false, `Google denied access: ${errParam}`));
        return;
      }
      const pending = consumeGoogleSeoAuthState(state, nonce);
      if (!code || !pending) {
        res
          .status(400)
          .type('html')
          .send(renderGoogleCallbackHtml(false, 'Invalid or expired OAuth state. Please try connecting again.'));
        return;
      }

      try {
        const result = await exchangeGoogleSeoCode(code, pending.redirectUri, {
          uid: pending.adminUid,
          email: pending.adminEmail,
        });
        if (!result.ok) {
          res.status(400).type('html').send(renderGoogleCallbackHtml(false, result.error || 'Token exchange failed.'));
          return;
        }
        emitSeoRealtime('google_connected', { accountEmail: result.email || '' });
        res
          .status(200)
          .type('html')
          .send(renderGoogleCallbackHtml(true, `Connected ${result.email || 'Google Search Console account'}.`));
      } catch (err) {
        res
          .status(500)
          .type('html')
          .send(renderGoogleCallbackHtml(false, err instanceof Error ? err.message : 'OAuth callback error.'));
      }
    })
  );

  // =========================================================================
  // 3. ADMIN SEO CENTER API (ALL STRICTLY ADMIN-PROTECTED)
  // =========================================================================
  app.get(
    '/api/admin/seo/overview',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const [config, oauth, vercel, dnsLogs, sitemapLogs, inspections, latestAudit, activityLogs, queue, sitemapsMeta] =
        await Promise.all([
          getSeoConfig(),
          getSeoOAuthRecord(),
          getEffectiveVercelConfig(),
          getSeoDnsLogs(),
          getSeoSitemapLogs(),
          getSeoInspections(),
          getLatestSeoAudit(),
          getSeoActivityLogs(),
          getDiscoveryQueue(),
          generateAllSitemaps(false),
        ]);
      const envInfo = getGoogleSeoOAuthEnv();

      res.json({
        siteUrl: SEO_SITE_URL,
        gscProperty: config.gscProperty || SEO_GSC_PROPERTY,
        config: {
          siteDomain: config.siteDomain,
          gscProperty: config.gscProperty,
          siteVerified: config.siteVerified,
          verifiedAt: config.verifiedAt,
          verificationToken: config.verificationToken,
          lastDnsCheckAt: config.lastDnsCheckAt,
          lastDnsPropagationOk: config.lastDnsPropagationOk,
          lastDnsRecordsFound: config.lastDnsRecordsFound || [],
          autoSitemapResubmit: config.autoSitemapResubmit,
          autoDiscoveryEnabled: config.autoDiscoveryEnabled,
          inspectionRateLimitPerMin: config.inspectionRateLimitPerMin,
          lastSitemapSubmittedAt: config.lastSitemapSubmittedAt,
          lastSitemapStatus: config.lastSitemapStatus,
          vercelConnected: Boolean(config.vercelConnected && vercel.configured),
          vercelLastTestAt: config.vercelLastTestAt,
          vercelLastTestError: config.vercelLastTestError,
          updatedAt: config.updatedAt,
        },
        googleOAuth: {
          configured: envInfo.configured,
          encryptionPersistent: envInfo.encryptionPersistent,
          redirectUri: envInfo.redirectUri,
          connected: oauth.connected,
          accountEmail: oauth.accountEmail || '',
          scopes: oauth.scopes || [],
          expiresAt: oauth.expiresAt,
          connectedAt: oauth.connectedAt,
          lastRefreshedAt: oauth.lastRefreshedAt,
          lastError: oauth.lastError,
        },
        vercel: {
          configured: vercel.configured,
          tokenSource: vercel.tokenSource,
          tokenMasked: vercel.tokenMasked,
          teamId: vercel.teamId,
          projectId: vercel.projectId,
          domain: vercel.domain,
          connected: Boolean(config.vercelConnected && vercel.configured),
          lastTestAt: config.vercelLastTestAt,
          lastTestError: config.vercelLastTestError,
        },
        envChecklist: [
          { name: 'GOOGLE_CLIENT_ID', set: Boolean(envInfo.clientId) },
          { name: 'GOOGLE_CLIENT_SECRET', set: Boolean(envInfo.clientSecret) },
          { name: 'GOOGLE_REDIRECT_URI', set: Boolean(process.env['GOOGLE_REDIRECT_URI']) },
          { name: 'VERCEL_ACCESS_TOKEN', set: Boolean(process.env['VERCEL_ACCESS_TOKEN'] || vercel.configured) },
          { name: 'VERCEL_TEAM_ID', set: Boolean(process.env['VERCEL_TEAM_ID'] || vercel.teamId), optional: true },
          { name: 'VERCEL_PROJECT_ID', set: Boolean(process.env['VERCEL_PROJECT_ID'] || vercel.projectId) },
          { name: 'SEO_TOKEN_ENCRYPTION_KEY', set: envInfo.encryptionPersistent },
        ],
        sitemaps: {
          counts: sitemapsMeta.counts,
          builtAt: sitemapsMeta.builtAt,
          availableFiles: Object.keys(sitemapsMeta.files),
          logs: sitemapLogs.slice(0, 40),
        },
        dnsLogs: dnsLogs.slice(0, 40),
        inspections: inspections.slice(0, 80),
        discoveryQueue: queue.slice(0, 60),
        latestAudit,
        activityLogs: activityLogs.slice(0, 80),
      });
    })
  );

  app.post(
    '/api/admin/seo/google/disconnect',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      await disconnectGoogleSeo({ uid: req.uid!, email: req.userEmail || '' }, deps.extractSupabaseToken(req));
      emitSeoRealtime('google_disconnected');
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/seo/google/request-txt-token',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const result = await requestGoogleDnsTxtToken(
        { uid: req.uid!, email: req.userEmail || '' },
        deps.extractSupabaseToken(req)
      );
      if (result.ok) emitSeoRealtime('txt_token_requested');
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.post(
    '/api/admin/seo/google/verify-domain',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const result = await verifyGoogleDomainOwnership(
        { uid: req.uid!, email: req.userEmail || '' },
        deps.extractSupabaseToken(req)
      );
      emitSeoRealtime('domain_verified_checked', { ok: result.ok });
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.post(
    '/api/admin/seo/vercel/config',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const body = (req.body || {}) as {
        vercelAccessToken?: string;
        vercelTeamId?: string;
        vercelProjectId?: string;
      };
      const patch: Record<string, unknown> = {
        vercelTeamId: typeof body.vercelTeamId === 'string' ? body.vercelTeamId.trim() : undefined,
        vercelProjectId: typeof body.vercelProjectId === 'string' ? body.vercelProjectId.trim() : undefined,
      };
      if (typeof body.vercelAccessToken === 'string' && body.vercelAccessToken.trim()) {
        patch.encryptedVercelToken = encryptSecret(body.vercelAccessToken.trim());
        patch.vercelTokenUpdatedAt = new Date().toISOString();
      }
      await saveSeoConfig(patch, deps.extractSupabaseToken(req));
      await appendSeoActivity(
        {
          category: 'vercel',
          action: 'Updated Vercel DNS Configuration',
          status: 'ok',
          details: `Project ID: ${patch.vercelProjectId || 'unchanged'}, Team ID: ${patch.vercelTeamId || 'personal scope'}.`,
          actorId: req.uid,
          actorEmail: req.userEmail,
        },
        deps.extractSupabaseToken(req)
      );
      const testRes = await testVercelConnection({ uid: req.uid!, email: req.userEmail || '' }, deps.extractSupabaseToken(req));
      emitSeoRealtime('vercel_config_updated', { connected: testRes.ok });
      res.json({ ok: true, connected: testRes.ok, testError: testRes.error, recordCount: testRes.records.length });
    })
  );

  app.post(
    '/api/admin/seo/vercel/disconnect',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      await saveSeoConfig(
        {
          encryptedVercelToken: '',
          vercelConnected: false,
          vercelLastTestError: undefined,
        },
        deps.extractSupabaseToken(req)
      );
      await appendSeoActivity(
        {
          category: 'vercel',
          action: 'Disconnected Stored Vercel Token',
          status: 'ok',
          details: 'Stored Vercel token cleared. Server env VERCEL_ACCESS_TOKEN (if set) remains managed in Vercel settings.',
          actorId: req.uid,
          actorEmail: req.userEmail,
        },
        deps.extractSupabaseToken(req)
      );
      emitSeoRealtime('vercel_disconnected');
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/seo/vercel/test',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const result = await testVercelConnection(
        { uid: req.uid!, email: req.userEmail || '' },
        deps.extractSupabaseToken(req)
      );
      emitSeoRealtime('vercel_tested', { ok: result.ok });
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.get(
    '/api/admin/seo/vercel/records',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const result = await listVercelDnsRecords();
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.post(
    '/api/admin/seo/vercel/create-txt-record',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const body = (req.body || {}) as { value?: string; confirmed?: boolean };
      const result = await createVercelGoogleTxtRecord(
        String(body.value || ''),
        Boolean(body.confirmed),
        { uid: req.uid!, email: req.userEmail || '' },
        deps.extractSupabaseToken(req)
      );
      if (result.ok) emitSeoRealtime('vercel_txt_created');
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.post(
    '/api/admin/seo/dns/lookup',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const cfg = await getSeoConfig();
      const result = await lookupPublicDnsTxt(cfg.siteDomain, cfg.verificationToken);
      res.json(result);
    })
  );

  app.post(
    '/api/admin/seo/sitemaps/rebuild',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      invalidateSitemapCache();
      const built = await generateAllSitemaps(true);
      await appendSeoActivity(
        {
          category: 'sitemap',
          action: 'Rebuilt Dynamic XML Sitemaps',
          status: 'ok',
          details: `Total URLs: ${built.counts.total} (songs: ${built.counts.songs}, albums: ${built.counts.albums}, videos: ${built.counts.videos}, artists: ${built.counts.artists}).`,
          actorId: req.uid,
          actorEmail: req.userEmail,
        },
        deps.extractSupabaseToken(req)
      );
      emitSeoRealtime('sitemaps_rebuilt', { totalUrls: built.counts.total });
      res.json({ ok: true, counts: built.counts, builtAt: built.builtAt, files: Object.keys(built.files) });
    })
  );

  app.post(
    '/api/admin/seo/sitemaps/submit',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const sitemapUrl = typeof req.body?.sitemapUrl === 'string' ? req.body.sitemapUrl : `${SEO_SITE_URL}/sitemap.xml`;
      const result = await submitSitemapToGoogle(
        sitemapUrl,
        { uid: req.uid!, email: req.userEmail || '' },
        { bypassThrottle: true, sbToken: deps.extractSupabaseToken(req) }
      );
      emitSeoRealtime('sitemap_submitted', { ok: result.ok });
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.get(
    '/api/admin/seo/sitemaps/google-status',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const result = await listGoogleSitemaps();
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.get(
    '/api/admin/seo/analytics',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const days = Math.min(Math.max(Number(req.query.days || 28), 1), 365);
      const end = new Date();
      end.setDate(end.getDate() - 1);
      const start = new Date(end);
      start.setDate(start.getDate() - days);
      const fmt = (d: Date) => d.toISOString().slice(0, 10);
      const startDate = String(req.query.startDate || fmt(start));
      const endDate = String(req.query.endDate || fmt(end));
      const country = typeof req.query.country === 'string' ? req.query.country : undefined;

      const [byDate, byQuery, byPage, byCountry, byDevice] = await Promise.all([
        querySearchAnalytics({ startDate, endDate, country, dimensions: ['date'], rowLimit: 365 }),
        querySearchAnalytics({ startDate, endDate, country, dimensions: ['query'], rowLimit: 25 }),
        querySearchAnalytics({ startDate, endDate, country, dimensions: ['page'], rowLimit: 25 }),
        querySearchAnalytics({ startDate, endDate, dimensions: ['country'], rowLimit: 25 }),
        querySearchAnalytics({ startDate, endDate, country, dimensions: ['device'], rowLimit: 10 }),
      ]);

      if (!byDate.ok) {
        res.status(400).json({ ok: false, available: false, error: byDate.error || 'Search Analytics unavailable.' });
        return;
      }

      const rows = byDate.rows || [];
      const totalClicks = rows.reduce((s, r) => s + Number(r.clicks || 0), 0);
      const totalImpressions = rows.reduce((s, r) => s + Number(r.impressions || 0), 0);
      const avgCtr = totalImpressions > 0 ? totalClicks / totalImpressions : 0;
      const avgPosition = rows.length > 0 ? rows.reduce((s, r) => s + Number(r.position || 0), 0) / rows.length : 0;

      res.json({
        ok: true,
        available: true,
        startDate,
        endDate,
        country: country || 'all',
        summary: {
          clicks: totalClicks,
          impressions: totalImpressions,
          ctr: avgCtr,
          position: avgPosition,
        },
        trend: rows.map((r) => ({ date: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
        topQueries: (byQuery.rows || []).map((r) => ({ query: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
        topPages: (byPage.rows || []).map((r) => ({ page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
        countries: (byCountry.rows || []).map((r) => ({ country: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
        devices: (byDevice.rows || []).map((r) => ({ device: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
      });
    })
  );

  app.post(
    '/api/admin/seo/inspect-url',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const rawUrl = String(req.body?.url || '').trim();
      const contentType = String(req.body?.contentType || 'page').slice(0, 40);
      if (!rawUrl.startsWith(SEO_SITE_URL)) {
        res.status(400).json({ error: `URL must belong to ${SEO_SITE_URL}.` });
        return;
      }
      const result = await inspectGoogleUrl(
        rawUrl,
        contentType,
        { uid: req.uid!, email: req.userEmail || '' },
        deps.extractSupabaseToken(req)
      );
      emitSeoRealtime('url_inspected', { url: rawUrl, ok: result.ok });
      res.status(result.ok ? 200 : 400).json(result);
    })
  );

  app.post(
    '/api/admin/seo/audit/run',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const report = await runRealSeoAudit(
        { uid: req.uid!, email: req.userEmail || '' },
        deps.extractSupabaseToken(req)
      );
      emitSeoRealtime('audit_completed', { score: report.score });
      res.json({ ok: true, report });
    })
  );

  app.post(
    '/api/admin/seo/settings',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const sbToken = deps.extractSupabaseToken(req);
      const body = (req.body || {}) as {
        autoSitemapResubmit?: boolean;
        autoDiscoveryEnabled?: boolean;
        inspectionRateLimitPerMin?: number;
        seoMetaTitle?: string;
        seoMetaDescription?: string;
        seoKeywords?: string;
        appName?: string;
      };
      const updated = await saveSeoConfig(
        {
          ...(typeof body.autoSitemapResubmit === 'boolean' ? { autoSitemapResubmit: body.autoSitemapResubmit } : {}),
          ...(typeof body.autoDiscoveryEnabled === 'boolean' ? { autoDiscoveryEnabled: body.autoDiscoveryEnabled } : {}),
          ...(Number.isFinite(Number(body.inspectionRateLimitPerMin))
            ? { inspectionRateLimitPerMin: Math.min(Math.max(Number(body.inspectionRateLimitPerMin), 1), 60) }
            : {}),
        },
        sbToken
      );

      let mergedAdminSettings: Record<string, unknown> | null = null;
      const hasGlobalMeta =
        typeof body.seoMetaTitle === 'string' ||
        typeof body.seoMetaDescription === 'string' ||
        typeof body.seoKeywords === 'string' ||
        typeof body.appName === 'string';
      if (hasGlobalMeta) {
        const existing =
          (await fetchExistingSupabasePayload('app_settings', 'admin_settings', { userAccessToken: sbToken }).catch(
            () => null
          )) || {};
        mergedAdminSettings = {
          ...existing,
          id: 'admin_settings',
          ...(typeof body.seoMetaTitle === 'string' ? { seoMetaTitle: body.seoMetaTitle.trim().slice(0, 120) } : {}),
          ...(typeof body.seoMetaDescription === 'string'
            ? { seoMetaDescription: body.seoMetaDescription.trim().slice(0, 320) }
            : {}),
          ...(typeof body.seoKeywords === 'string' ? { seoKeywords: body.seoKeywords.trim().slice(0, 300) } : {}),
          ...(typeof body.appName === 'string' && body.appName.trim()
            ? { appName: body.appName.trim().slice(0, 80) }
            : {}),
          updatedAt: new Date().toISOString(),
        };
        await pushBatchToSupabase(
          { app_settings: [mergedAdminSettings] },
          { userAccessToken: sbToken }
        ).catch(() => {});
        deps.invalidatePublicCatalogCache?.();
        deps.broadcastRealtimeEvent?.({
          table: 'app_settings',
          eventType: 'UPDATE',
          id: 'admin_settings',
          record: mergedAdminSettings,
        });
      }

      await appendSeoActivity(
        {
          category: 'settings',
          action: 'Updated SEO Automation & Metadata Settings',
          status: 'ok',
          details: `autoResubmit=${updated.autoSitemapResubmit}, autoDiscovery=${updated.autoDiscoveryEnabled}, rateLimit=${updated.inspectionRateLimitPerMin}/min${
            hasGlobalMeta ? ', globalMetaUpdated=true' : ''
          }`,
          actorId: req.uid,
          actorEmail: req.userEmail,
        },
        sbToken
      );
      emitSeoRealtime('settings_updated');
      res.json({ ok: true, config: updated, adminSettings: mergedAdminSettings });
    })
  );

  // =========================================================================
  // 4. ALBUM UPLOAD & K75 LIPILA PAYMENT ROUTES (ADMIN = FREE K0 BYPASS)
  // =========================================================================
  const validateTracksInput = (raw: unknown): AlbumTrackDraft[] => {
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item, idx) => {
        const t = item as Record<string, unknown>;
        return {
          id: String(t.id || `tmp_${idx + 1}`).slice(0, 80),
          trackNumber: Number.isFinite(Number(t.trackNumber)) ? Number(t.trackNumber) : idx + 1,
          title: String(t.title || '').trim().slice(0, 140),
          audioUrl: String(t.audioUrl || '').trim().slice(0, 1000),
          duration: String(t.duration || '0:00').slice(0, 20),
          durationSec: Number.isFinite(Number(t.durationSec)) ? Number(t.durationSec) : 0,
          featuredArtists: String(t.featuredArtists || '').trim().slice(0, 200),
          producerCredits: String(t.producerCredits || '').trim().slice(0, 200),
        };
      })
      .filter((t) => Boolean(t.title && t.audioUrl))
      .slice(0, 40);
  };

  app.get(
    '/api/albums/my',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!req.uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const sbToken = deps.extractSupabaseToken(req);
      const [allAlbums, myTxs, pricing] = await Promise.all([
        listSupabaseRows('albums', 1000).catch(() => []),
        listAlbumPaymentTxs({ userId: req.uid }),
        deps.getDynamicUploadPricing(sbToken, false),
      ]);
      const albums = allAlbums.filter((a) => String(a.artistId || '') === req.uid);
      const isAdminCaller = deps.isVerifiedAdminRequest(req);
      res.json({
        albumFeeZmw: isAdminCaller ? 0 : pricing.effectiveAlbumFeeZmw,
        standardAlbumFeeZmw: pricing.albumPublishFeeZmw,
        isAdminFree: isAdminCaller,
        albums,
        transactions: myTxs,
      });
    })
  );

  // Admin free album publish (K0 bypass — strictly admin only)
  app.post(
    '/api/albums/admin-publish',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const body = (req.body || {}) as Record<string, unknown>;
      const title = String(body.title || '').trim().slice(0, 140);
      const coverUrl = String(body.coverUrl || '').trim().slice(0, 1000);
      const tracks = validateTracksInput(body.tracks);
      if (!title || !coverUrl || tracks.length === 0) {
        res.status(400).json({ error: 'Album title, cover artwork, and at least one track with an audio file are required.' });
        return;
      }
      const albumId = `alb_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const paymentReference = `ZED-ALBUM-ADMIN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const albumType: AlbumType = body.albumType === 'EP' ? 'EP' : 'Full Album';
      const artistName = String(body.artistName || req.userEmail?.split('@')[0] || 'Zedvevo Admin').trim().slice(0, 120);
      const slug = slugifyAlbumTitle(title, albumId);
      const sbToken = deps.extractSupabaseToken(req);

      const pub = await publishPaidOrAdminAlbumToSupabase({
        albumId,
        userId: req.uid!,
        artistName,
        title,
        coverUrl,
        description: String(body.description || '').slice(0, 2000),
        genre: String(body.genre || 'Music').slice(0, 80),
        releaseDate: String(body.releaseDate || new Date().toISOString().slice(0, 10)).slice(0, 20),
        albumType,
        featuredArtists: String(body.featuredArtists || '').slice(0, 240),
        producerCredits: String(body.producerCredits || '').slice(0, 240),
        tracks,
        paymentReference,
        paymentStatus: 'admin_free',
        amountPaidZmw: 0,
        adminBypass: true,
        slug,
        sbToken,
      });

      if (!pub.ok) {
        res.status(500).json({ error: pub.error || 'Could not publish album.' });
        return;
      }

      const nowIso = new Date().toISOString();
      await saveAlbumPaymentTx(
        {
          id: crypto.randomUUID(),
          paymentReference,
          albumId,
          userId: req.uid!,
          userEmail: req.userEmail || '',
          artistName,
          albumTitle: title,
          albumType,
          trackCount: tracks.length,
          amount: 0,
          currency: ALBUM_CURRENCY,
          paymentMethod: 'Admin Free Bypass',
          phoneNumber: '',
          status: 'admin_free',
          adminBypass: true,
          verifiedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        sbToken
      );

      notifySeoContentPublished({ type: 'album', id: albumId, slug, title });
      res.json({ ok: true, adminBypass: true, amountPaidZmw: 0, album: pub.album });
    })
  );

  // Artist K75 ONCE per album payment initiation via Lipila
  app.post(
    '/api/payments/lipila/initiate-album',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!req.uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const sbToken = deps.extractSupabaseToken(req);
      const pricing = await deps.getDynamicUploadPricing(sbToken, true);
      const activeAlbumFeeZmw =
        Number.isFinite(pricing.effectiveAlbumFeeZmw) && pricing.effectiveAlbumFeeZmw >= 0
          ? pricing.effectiveAlbumFeeZmw
          : ALBUM_UPLOAD_FEE_ZMW;

      // Administrators ALWAYS bypass album payment (FREE K0)
      if (deps.isVerifiedAdminRequest(req)) {
        res.json({
          adminBypass: true,
          amount: 0,
          currency: ALBUM_CURRENCY,
          message: 'Administrator accounts upload albums FREE (K0). Use free publish.',
        });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const title = String(body.title || '').trim().slice(0, 140);
      const coverUrl = String(body.coverUrl || '').trim().slice(0, 1000);
      const tracks = validateTracksInput(body.tracks);
      if (!title || !coverUrl || tracks.length === 0) {
        res.status(400).json({ error: 'Album title, cover artwork, and at least one track audio file are required.' });
        return;
      }

      const albumId = `alb_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const slug = slugifyAlbumTitle(title, albumId);
      const albumType: AlbumType = body.albumType === 'EP' ? 'EP' : 'Full Album';
      const artistName = String(body.artistName || req.userEmail?.split('@')[0] || 'Artist').trim().slice(0, 120);
      const nowIso = new Date().toISOString();
      const safeEmail = String(body.customerEmail || req.userEmail || '').trim().slice(0, 160);

      // If admin configured album uploads as FREE (K0) or disabled upload fees, publish immediately without charging
      if (activeAlbumFeeZmw <= 0) {
        const freeRef = `ZED-ALBUM-FREE-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const pub = await publishPaidOrAdminAlbumToSupabase({
          albumId,
          userId: req.uid,
          artistName,
          title,
          coverUrl,
          description: String(body.description || '').slice(0, 2000),
          genre: String(body.genre || 'Music').slice(0, 80),
          releaseDate: String(body.releaseDate || nowIso.slice(0, 10)).slice(0, 20),
          albumType,
          featuredArtists: String(body.featuredArtists || '').slice(0, 240),
          producerCredits: String(body.producerCredits || '').slice(0, 240),
          tracks,
          paymentReference: freeRef,
          paymentStatus: 'admin_free',
          amountPaidZmw: 0,
          adminBypass: false,
          slug,
          sbToken,
        });
        if (!pub.ok) {
          res.status(500).json({ error: pub.error || 'Could not publish free album.' });
          return;
        }
        await saveAlbumPaymentTx(
          {
            id: crypto.randomUUID(),
            paymentReference: freeRef,
            albumId,
            userId: req.uid,
            userEmail: safeEmail,
            artistName,
            albumTitle: title,
            albumType,
            trackCount: tracks.length,
            amount: 0,
            currency: ALBUM_CURRENCY,
            paymentMethod: 'Free Upload Pricing',
            phoneNumber: '',
            status: 'paid',
            adminBypass: false,
            verifiedAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          sbToken
        );
        notifySeoContentPublished({ type: 'album', id: albumId, slug, title });
        res.json({
          freePublish: true,
          status: 'paid',
          verified: true,
          amount: 0,
          currency: ALBUM_CURRENCY,
          paymentReference: freeRef,
          album: pub.album,
          message: `Album "${title}" published for FREE!`,
        });
        return;
      }

      const lipilaCfg = deps.getEffectiveLipilaConfig();
      if (!lipilaCfg.enabled || !lipilaCfg.apiKey) {
        res.status(503).json({ error: 'Lipila payments are not configured yet. Please contact administration.' });
        return;
      }

      const paymentReference = `ZED-ALBUM-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const paymentMode = body.paymentMode === 'card' ? 'card' : 'mobile_money';
      const appBase =
        (process.env['APP_URL'] || '').replace(/\/$/, '') ||
        `${req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${req.get('host')}`;
      const callbackUrl = lipilaCfg.webhookUrl || (appBase ? `${appBase}/api/payments/lipila/webhook` : undefined);

      const albumPayload = {
        title,
        coverUrl,
        description: String(body.description || '').slice(0, 2000),
        genre: String(body.genre || 'Music').slice(0, 80),
        releaseDate: String(body.releaseDate || nowIso.slice(0, 10)).slice(0, 20),
        albumType,
        featuredArtists: String(body.featuredArtists || '').slice(0, 240),
        producerCredits: String(body.producerCredits || '').slice(0, 240),
        tracks,
        slug,
      };

      if (paymentMode === 'card') {
        const cardRes = await initiateLipilaCardCheckout({
          apiUrl: lipilaCfg.apiUrl,
          apiKey: lipilaCfg.apiKey,
          apiSecret: lipilaCfg.apiSecret,
          merchantId: lipilaCfg.merchantId,
          callbackUrl,
          redirectUrl: `${appBase}/studio?albumRef=${encodeURIComponent(paymentReference)}`,
          currency: ALBUM_CURRENCY,
          amount: activeAlbumFeeZmw,
          referenceId: paymentReference,
          customerEmail: safeEmail || 'artist@zedvevo.xyz',
          customerName: String(body.customerName || artistName),
          phoneNumber: String(body.phoneNumber || '').trim() || undefined,
          countryCode: String(body.countryCode || 'ZM').trim().toUpperCase(),
          countryName: String(body.countryName || 'Zambia').trim(),
          city: String(body.city || '').trim() || undefined,
          narration: `Zedvevo ${albumType} Upload: ${title} (${tracks.length} tracks · K${activeAlbumFeeZmw})`,
        });

        await saveAlbumPaymentTx(
          {
            id: crypto.randomUUID(),
            paymentReference,
            albumId,
            userId: req.uid,
            userEmail: safeEmail,
            artistName,
            albumTitle: title,
            albumType,
            trackCount: tracks.length,
            amount: activeAlbumFeeZmw,
            currency: ALBUM_CURRENCY,
            paymentMethod: 'Visa / Mastercard',
            phoneNumber: String(body.phoneNumber || ''),
            status: cardRes.ok ? 'pending' : 'failed',
            adminBypass: false,
            providerTransactionId: cardRes.providerTransactionId,
            checkoutUrl: cardRes.checkoutUrl,
            failureReason: cardRes.ok ? undefined : cardRes.message,
            statusMessage: cardRes.message,
            albumPayload,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          sbToken
        );

        if (!cardRes.ok) {
          res.status(502).json({ status: 'failed', paymentReference, error: cardRes.message || 'Card checkout failed.' });
          return;
        }
        res.json({
          status: 'pending',
          amount: activeAlbumFeeZmw,
          currency: ALBUM_CURRENCY,
          paymentReference,
          checkoutUrl: cardRes.checkoutUrl,
          message: `Complete your K${activeAlbumFeeZmw} card checkout to publish "${title}".`,
        });
        return;
      }

      // Mobile Money flow
      const method = String(body.method || 'MTN Mobile Money');
      const normalizedPhone = deps.normalizeZambianMobile(String(body.phoneNumber || ''));
      if (!normalizedPhone) {
        res.status(400).json({ error: 'Enter a valid Mobile Money number with country code (e.g. +26097xxxxxxx).' });
        return;
      }
      const response = await fetch(`${lipilaCfg.apiUrl}/collections/mobile-money`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': lipilaCfg.apiKey,
          ...(lipilaCfg.apiSecret ? { 'x-api-secret': lipilaCfg.apiSecret } : {}),
        },
        body: JSON.stringify({
          currency: ALBUM_CURRENCY,
          amount: activeAlbumFeeZmw,
          accountNumber: normalizedPhone,
          paymentType: deps.mapMethodToLipilaType(method),
          referenceId: paymentReference,
          ...(safeEmail ? { email: safeEmail } : {}),
          ...(callbackUrl ? { callbackUrl } : {}),
          ...(lipilaCfg.merchantId ? { merchantId: lipilaCfg.merchantId } : {}),
          ...(lipilaCfg.merchantChatId ? { merchantChatId: lipilaCfg.merchantChatId } : {}),
          narration: `Zedvevo ${albumType} Upload: ${title} (K${activeAlbumFeeZmw})`,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
      const gatewayMsg = String(inner?.message || data?.message || '');
      const detailed = deps.extractLipilaErrorDetail(data, gatewayMsg);
      const providerTxId = String(inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || '');

      if (!response.ok) {
        await saveAlbumPaymentTx(
          {
            id: crypto.randomUUID(),
            paymentReference,
            albumId,
            userId: req.uid,
            userEmail: safeEmail,
            artistName,
            albumTitle: title,
            albumType,
            trackCount: tracks.length,
            amount: activeAlbumFeeZmw,
            currency: ALBUM_CURRENCY,
            paymentMethod: method,
            phoneNumber: normalizedPhone,
            status: 'failed',
            adminBypass: false,
            providerTransactionId: providerTxId || undefined,
            failureReason: detailed || gatewayMsg || `Lipila rejected the K${activeAlbumFeeZmw} album payment request.`,
            albumPayload,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          sbToken
        );
        res.status(response.status === 402 ? 402 : response.status).json({
          status: 'failed',
          paymentReference,
          error: detailed || gatewayMsg || `Lipila rejected the K${activeAlbumFeeZmw} album payment request.`,
        });
        return;
      }

      await saveAlbumPaymentTx(
        {
          id: crypto.randomUUID(),
          paymentReference,
          albumId,
          userId: req.uid,
          userEmail: safeEmail,
          artistName,
          albumTitle: title,
          albumType,
          trackCount: tracks.length,
          amount: activeAlbumFeeZmw,
          currency: ALBUM_CURRENCY,
          paymentMethod: method,
          phoneNumber: normalizedPhone,
          status: 'pending',
          adminBypass: false,
          providerTransactionId: providerTxId || undefined,
          statusMessage: gatewayMsg || `Approve the K${activeAlbumFeeZmw} Mobile Money prompt on your phone.`,
          albumPayload,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        sbToken
      );

      res.json({
        status: 'pending',
        amount: activeAlbumFeeZmw,
        currency: ALBUM_CURRENCY,
        paymentReference,
        providerTransactionId: providerTxId || undefined,
        message: `Approve the K${activeAlbumFeeZmw} Mobile Money prompt on your phone to publish "${title}".`,
      });
    })
  );

  // Verify album payment status & publish once confirmed by Lipila
  app.get(
    '/api/payments/lipila/album/status/:referenceId',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      const referenceId = String(req.params.referenceId || '').trim();
      const tx = await getAlbumPaymentTx(referenceId);
      if (!tx) {
        res.status(404).json({ error: 'Album payment reference not found.' });
        return;
      }
      if (tx.userId !== req.uid && !deps.isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Not authorized to inspect this album payment.' });
        return;
      }
      if (tx.status === 'paid' || tx.status === 'admin_free') {
        res.json({ status: tx.status, verified: true, paymentReference: tx.paymentReference, albumId: tx.albumId });
        return;
      }
      if (tx.status !== 'pending') {
        res.json({ status: tx.status, verified: false, failureReason: tx.failureReason, paymentReference: tx.paymentReference });
        return;
      }

      const requiredAmount = Number.isFinite(Number(tx.amount)) && Number(tx.amount) > 0 ? Number(tx.amount) : ALBUM_UPLOAD_FEE_ZMW;
      const lipilaCfg = deps.getEffectiveLipilaConfig();
      if (!lipilaCfg.apiKey) {
        res.status(503).json({
          status: 'pending',
          verified: false,
          paymentReference: tx.paymentReference,
          error: 'Lipila.io live credentials are not configured on the server.',
        });
        return;
      }
      const gw = await deps.queryLipilaGatewayTransaction(referenceId, requiredAmount, tx.providerTransactionId);
      const sbToken = deps.extractSupabaseToken(req);
      const isCurrencyValid =
        gw.hasExplicitCurrency !== false && String(gw.currency || '').toUpperCase() === ALBUM_CURRENCY;
      const isAmountValid = gw.hasExplicitAmount !== false && Number.isFinite(gw.amount) && gw.amount >= requiredAmount;
      const isStatusExplicit = gw.hasExplicitStatus !== false;
      const isStrictPaid =
        gw.ok &&
        gw.status === 'paid' &&
        isStatusExplicit &&
        isAmountValid &&
        isCurrencyValid &&
        Boolean(gw.providerTransactionId);

      if (isStrictPaid && tx.albumPayload) {
        const nowIso = new Date().toISOString();
        const pub = await publishPaidOrAdminAlbumToSupabase({
          albumId: tx.albumId,
          userId: tx.userId,
          artistName: tx.artistName,
          ...tx.albumPayload,
          paymentReference: tx.paymentReference,
          paymentStatus: 'paid',
          amountPaidZmw: requiredAmount,
          adminBypass: false,
          sbToken,
        });
        if (!pub.ok) {
          res.status(500).json({ status: 'pending', verified: false, error: pub.error || 'Payment verified, but publishing album failed. Retry check.' });
          return;
        }
        tx.status = 'paid';
        tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
        tx.verifiedAt = nowIso;
        tx.failureReason = undefined;
        await saveAlbumPaymentTx(tx, sbToken);
        notifySeoContentPublished({ type: 'album', id: tx.albumId, slug: tx.albumPayload.slug, title: tx.albumPayload.title });
        void deps.sendWebPushToTopic('admin', {
          title: `New Album Published: K${requiredAmount}`,
          body: `${tx.artistName} published "${tx.albumTitle}" (${tx.trackCount} tracks).`,
          url: '/admin',
          category: 'payment',
          tag: `alb-${tx.paymentReference}`,
        }).catch(() => {});
        void deps.recordServerActivityLog({
          actionType: 'album_published_paid',
          userId: tx.userId,
          targetType: 'album',
          affectedRecordId: tx.albumId,
          details: `${tx.artistName} paid K${requiredAmount} ZMW and published ${tx.albumType} "${tx.albumTitle}".`,
        }).catch(() => {});
        res.json({ status: 'paid', verified: true, albumId: tx.albumId, album: pub.album, paymentReference: tx.paymentReference });
        return;
      }

      if (gw.ok && gw.status === 'paid') {
        // Never persist or unlock on a paid response with missing/mismatched amount, currency, or transaction id
        tx.status = 'failed';
        tx.failureReason = `Payment verification failed: Lipila response did not match K${requiredAmount} ${ALBUM_CURRENCY} requirements.`;
        tx.statusMessage = tx.failureReason;
        await saveAlbumPaymentTx(tx, sbToken);
        res.status(400).json({
          status: 'failed',
          verified: false,
          failureReason: tx.failureReason,
          paymentReference: tx.paymentReference,
        });
        return;
      }

      if (gw.ok && gw.status !== 'pending') {
        const mappedFail: AlbumPaymentStatus =
          gw.status === 'insufficient_funds' ||
          gw.status === 'declined' ||
          gw.status === 'cancelled' ||
          gw.status === 'timeout'
            ? gw.status
            : 'failed';
        (tx as { status: AlbumPaymentStatus }).status = mappedFail;
        tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
        tx.failureReason = gw.message || `Payment ${mappedFail}.`;
        tx.statusMessage = tx.failureReason;
        await saveAlbumPaymentTx(tx, sbToken);
        res.json({ status: tx.status, verified: false, failureReason: tx.failureReason, paymentReference: tx.paymentReference });
        return;
      }

      res.json({
        status: 'pending',
        verified: false,
        gatewayLookupFailed: !gw.ok,
        gatewayHttpStatus: gw.httpStatus,
        paymentReference: tx.paymentReference,
        message: gw.message || 'Waiting for Lipila payment confirmation.',
      });
    })
  );

  // Edit album details, artwork, or tracks (owner or admin)
  app.patch(
    '/api/albums/:albumId',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      const albumId = String(req.params.albumId || '').trim();
      const reader = resolveReadClient();
      const writer = resolveWriteClient(deps.extractSupabaseToken(req));
      if (!reader || !writer) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const existing = await fetchExistingSupabasePayload('albums', albumId);
      if (!existing) {
        res.status(404).json({ error: 'Album not found.' });
        return;
      }
      if (String(existing.artistId || '') !== req.uid && !deps.isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Not authorized to edit this album.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const nowIso = new Date().toISOString();
      const nextPayload: Record<string, unknown> = {
        ...existing,
        ...(typeof body.title === 'string' && body.title.trim() ? { title: body.title.trim().slice(0, 140) } : {}),
        ...(typeof body.description === 'string' ? { description: body.description.slice(0, 2000) } : {}),
        ...(typeof body.genre === 'string' && body.genre.trim() ? { genre: body.genre.trim().slice(0, 80) } : {}),
        ...(typeof body.releaseDate === 'string' && body.releaseDate.trim() ? { releaseDate: body.releaseDate.trim().slice(0, 20) } : {}),
        ...(body.albumType === 'EP' || body.albumType === 'Full Album' ? { albumType: body.albumType } : {}),
        ...(typeof body.coverUrl === 'string' && body.coverUrl.trim() ? { coverUrl: body.coverUrl.trim(), ogImageUrl: body.coverUrl.trim(), mobileThumbnailUrl: body.coverUrl.trim() } : {}),
        ...(typeof body.featuredArtists === 'string' ? { featuredArtists: body.featuredArtists.slice(0, 240) } : {}),
        ...(typeof body.producerCredits === 'string' ? { producerCredits: body.producerCredits.slice(0, 240) } : {}),
        ...(Array.isArray(body.tracks)
          ? { tracks: validateTracksInput(body.tracks), trackIds: validateTracksInput(body.tracks).map((t) => t.id) }
          : {}),
        updatedAt: nowIso,
      };

      const { error } = await writer.client.from('albums').upsert(
        { id: albumId, payload: nextPayload, updated_at: nowIso },
        { onConflict: 'id' }
      );
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      invalidateSitemapCache();
      res.json({ ok: true, album: nextPayload });
    })
  );

  // Admin Albums Overview & Approval
  app.get(
    '/api/admin/albums/overview',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const pricing = await deps.getDynamicUploadPricing(deps.extractSupabaseToken(req), true);
      const data = await getAdminAlbumSummary(pricing.albumPublishFeeZmw);
      res.json(data);
    })
  );

  app.post(
    '/api/admin/albums/:albumId/publish-status',
    deps.requireFirebaseAuth,
    deps.safeAsync(async (req: AuthReq, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const albumId = String(req.params.albumId || '').trim();
      const isPublished = Boolean(req.body?.isPublished);
      const reader = resolveReadClient();
      const writer = resolveWriteClient(deps.extractSupabaseToken(req));
      if (!reader || !writer) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const existing = await fetchExistingSupabasePayload('albums', albumId);
      if (!existing) {
        res.status(404).json({ error: 'Album not found.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const updated = { ...existing, isPublished, updatedAt: nowIso };
      const { error } = await writer.client.from('albums').upsert({ id: albumId, payload: updated, updated_at: nowIso }, { onConflict: 'id' });
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      invalidateSitemapCache();
      res.json({ ok: true, album: updated });
    })
  );
}

// Helper for Lipila webhook handler in serverApp.ts
export async function fulfillAlbumPaymentFromWebhook(
  referenceId: string,
  providerTxId: string,
  queryLipila: SeoAndAlbumRouteDeps['queryLipilaGatewayTransaction'],
  sendAdminPush: SeoAndAlbumRouteDeps['sendWebPushToTopic']
): Promise<boolean> {
  if (!referenceId.startsWith('ZED-ALBUM-')) return false;
  const tx = await getAlbumPaymentTx(referenceId);
  if (!tx || tx.status === 'paid' || tx.status === 'admin_free' || !tx.albumPayload) return false;
  const requiredAmount = Number.isFinite(Number(tx.amount)) && Number(tx.amount) > 0 ? Number(tx.amount) : ALBUM_UPLOAD_FEE_ZMW;
  const gw = await queryLipila(referenceId, requiredAmount, tx.providerTransactionId || providerTxId);
  const isCurrencyValid =
    gw.hasExplicitCurrency !== false && String(gw.currency || '').toUpperCase() === ALBUM_CURRENCY;
  const isAmountValid = gw.hasExplicitAmount !== false && Number.isFinite(gw.amount) && gw.amount >= requiredAmount;
  const isStrictPaid =
    gw.ok &&
    gw.status === 'paid' &&
    gw.hasExplicitStatus !== false &&
    isAmountValid &&
    isCurrencyValid &&
    Boolean(gw.providerTransactionId);

  if (isStrictPaid) {
    const pub = await publishPaidOrAdminAlbumToSupabase({
      albumId: tx.albumId,
      userId: tx.userId,
      artistName: tx.artistName,
      ...tx.albumPayload,
      paymentReference: tx.paymentReference,
      paymentStatus: 'paid',
      amountPaidZmw: requiredAmount,
      adminBypass: false,
    });
    if (pub.ok) {
      tx.status = 'paid';
      tx.providerTransactionId = gw.providerTransactionId || providerTxId || tx.providerTransactionId;
      tx.verifiedAt = new Date().toISOString();
      tx.failureReason = undefined;
      await saveAlbumPaymentTx(tx);
      notifySeoContentPublished({ type: 'album', id: tx.albumId, slug: tx.albumPayload.slug, title: tx.albumPayload.title });
      void sendAdminPush('admin', {
        title: `Album Payment Confirmed: K${requiredAmount}`,
        body: `${tx.artistName} published "${tx.albumTitle}" (${tx.trackCount} tracks) via webhook.`,
        url: '/admin',
        category: 'payment',
        tag: `alb-${tx.paymentReference}`,
      }).catch(() => {});
      return true;
    }
  } else if (gw.ok && gw.status === 'paid') {
    tx.status = 'failed';
    tx.failureReason = `Payment verification failed: Lipila response did not match K${requiredAmount} ${ALBUM_CURRENCY} requirements.`;
    tx.statusMessage = tx.failureReason;
    await saveAlbumPaymentTx(tx);
  } else if (gw.ok && gw.status !== 'pending') {
    tx.status =
      gw.status === 'insufficient_funds' ||
      gw.status === 'declined' ||
      gw.status === 'cancelled' ||
      gw.status === 'timeout'
        ? gw.status
        : 'failed';
    tx.providerTransactionId = gw.providerTransactionId || providerTxId || tx.providerTransactionId;
    tx.failureReason = gw.message || `Payment ${tx.status}.`;
    tx.statusMessage = tx.failureReason;
    await saveAlbumPaymentTx(tx);
  }
  return false;
}
