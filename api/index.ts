import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './_serverApp.mjs';

function resolveDistIndexHtml(): string | null {
  const candidates = [path.resolve(process.cwd(), 'dist', 'index.html')];
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(dir, '../dist/index.html'));
  } catch {
    // Ignore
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
    const app = createApiApp({ isProd: true });
    // Fallback for rewritten share routes (/video/*, /post/*, /song/*) when no share metadata exists
    app.get(['/video/*', '/post/*', '/song/*'], (_req: Request, res: Response) => {
      const indexHtml = resolveDistIndexHtml();
      if (indexHtml) {
        res.status(200).sendFile(indexHtml);
        return;
      }
      res.redirect(302, '/');
    });
    return app;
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
export default app;

