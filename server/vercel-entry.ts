import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from '../serverApp.ts';

function resolveDistIndexHtml(): string | null {
  const candidates = [path.resolve(process.cwd(), 'dist', 'index.html')];
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(dir, '../dist/index.html'));
  } catch {
    // Ignore import.meta path resolution issues in serverless runtimes
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function buildVercelExpressApp() {
  try {
    return createApiApp({
      isProd: true,
      postApiFallback: (fallbackApp) => {
        // Fallback for rewritten share routes when dist/index.html needs to be served
        fallbackApp.get(
          [
            '/video/*',
            '/post/*',
            '/song/*',
            '/album/*',
            '/playlist/*',
            '/podcast/*',
            '/episode/*',
            '/artist/*',
            '/profile/*',
            '/nominee/*',
            '/awards/*',
            '/awards',
            '/',
          ],
          (_req: Request, res: Response) => {
          const indexHtml = resolveDistIndexHtml();
          if (indexHtml) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.setHeader('Surrogate-Control', 'no-store');
            res.setHeader('CDN-Cache-Control', 'no-store');
            res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
            res.status(200).sendFile(indexHtml);
            return;
          }
          res.redirect(302, '/');
        });
      },
    });
  } catch (err) {
    const fallback = express();
    fallback.use((_req: Request, res: Response) => {
      res.status(500).json({
        error: err instanceof Error && err.message ? err.message : 'Backend initialization failed.',
      });
    });
    return fallback;
  }
}

const app = buildVercelExpressApp();

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      res.once('finish', finish);
      res.once('close', finish);
      res.once('error', finish);
      req.once('aborted', finish);

      const next: NextFunction = (err?: unknown) => {
        if (!res.headersSent) {
          const isApi = Boolean(req.path?.startsWith('/api') || req.url?.startsWith('/api'));
          if (err) {
            const msg = err instanceof Error && err.message ? err.message : 'Serverless invocation error.';
            if (isApi) {
              res.status(500).json({ error: msg });
            } else {
              res.status(500).send(msg);
            }
          } else if (isApi) {
            res.status(404).json({ error: 'API endpoint not found.' });
          } else {
            res.status(404).send('Not found.');
          }
        }
        finish();
      };

      (app as unknown as (r: Request, s: Response, n: NextFunction) => void)(req, res, next);
    });
  } catch (err) {
    console.error('[vercel-handler-fatal]', req.method, req.url, err);
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error && err.message ? err.message : 'Unexpected server error.',
      });
    }
  }
}
