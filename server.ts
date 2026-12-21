import dotenv from 'dotenv';
import path from 'path';
import express, { type Request, type Response } from 'express';
import { createApiApp } from './serverApp.ts';

try {
  dotenv.config();
} catch {
  // Ignore when .env is absent
}

const PORT = Number(process.env.PORT || 3000);

export async function createServerApp() {
  const isProd =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME);

  const distDir = path.resolve(process.cwd(), 'dist');
  let viteServer: {
    transformIndexHtml: (url: string, html: string) => Promise<string>;
    middlewares: express.RequestHandler;
  } | null = null;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      plugins: [
        {
          name: 'zedvevo-disable-hmr-ws-client',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs') || id.includes('@vite/client')) {
              return {
                code: code
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR WebSocket disabled in middleware mode */'
                  )
                  .replace(
                    'setupForwardConsoleHandler(transport, forwardConsole);',
                    '/* console forwarding disabled with HMR */'
                  ),
                map: null,
              };
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
  }

  const app = createApiApp({
    isProd,
    transformHtml: viteServer ? (url, html) => viteServer!.transformIndexHtml(url, html) : undefined,
  });

  if (viteServer) {
    app.use((req: Request, res: Response, next: express.NextFunction) => {
      if (req.path === '/' || req.path === '/sw.js' || req.path.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    app.use(viteServer.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath).toLowerCase();
          if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.setHeader('Surrogate-Control', 'no-store');
            res.setHeader('CDN-Cache-Control', 'no-store');
            res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate, max-age=0');
          }
        },
      })
    );
    app.get(/.*/, (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Surrogate-Control', 'no-store');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err: unknown, req: Request, res: Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api/')) {
      console.error('[server-api-error]', req.method, req.originalUrl, err);
      res.status(500).json({
        error: err instanceof Error && err.message ? err.message : 'Internal server error.',
      });
      return;
    }
    next(err);
  });

  return app;
}

if (!process.env.VERCEL && !process.env.VERCEL_ENV) {
  createServerApp().then((app) => {
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`Zedvevo server running on http://0.0.0.0:${PORT}`);
      void import('./server/supabaseService.ts')
        .then(({ getSupabaseWriteClient, migrateLocalUploadsToSupabaseStorage }) => {
          if (!getSupabaseWriteClient()) {
            return null;
          }
          return migrateLocalUploadsToSupabaseStorage(path.resolve(process.cwd(), 'uploads'));
        })
        .then((res) => {
          if (!res) return;
          if (res.uploaded.length > 0 || res.errors.length > 0) {
            const summary = `[supabase-media-sync] uploaded=${res.uploaded.length} skipped=${res.skipped.length} errors=${res.errors.length}`;
            if (res.errors.length > 0) {
              console.warn(`${summary} (${res.errors.slice(0, 3).join('; ')})`);
            } else {
              console.log(summary);
            }
          }
        })
        .catch((err) => {
          console.warn(
            '[supabase-media-sync] startup sync error:',
            err instanceof Error ? err.message : String(err)
          );
        });
    });
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;
    server.requestTimeout = 300_000;
  });
}
