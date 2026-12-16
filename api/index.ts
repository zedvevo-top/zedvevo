import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createApiApp } from '../serverApp.js';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

function getApp() {
  if (!cachedApp) {
    const app = createApiApp({ isProd: true });
    // Fallback for rewritten share routes (/video/*, /post/*, /song/*) when no share metadata exists
    app.get(['/video/*', '/post/*', '/song/*'], (_req: Request, res: Response) => {
      const indexHtml = path.resolve(process.cwd(), 'dist', 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.status(200).sendFile(indexHtml);
        return;
      }
      res.redirect(302, '/');
    });
    cachedApp = app;
  }
  return cachedApp;
}

export default function handler(req: Request, res: Response) {
  try {
    const app = getApp();
    return app(req, res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Backend initialization failed.',
      });
    }
  }
}
