import path from 'path';
import express, { type Request, type Response } from 'express';
import { createApiApp } from './serverApp.js';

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
      server: { middlewareMode: true },
      appType: 'spa',
    });
  }

  const app = createApiApp({
    isProd,
    transformHtml: viteServer ? (url, html) => viteServer!.transformIndexHtml(url, html) : undefined,
  });

  if (viteServer) {
    app.use(viteServer.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

if (!process.env.VERCEL && !process.env.VERCEL_ENV) {
  createServerApp().then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Zedvevo server running on http://0.0.0.0:${PORT}`);
    });
  });
}
