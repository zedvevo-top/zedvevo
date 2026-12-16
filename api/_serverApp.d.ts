import type { Express } from 'express';

export interface CreateApiAppOptions {
  isProd?: boolean;
  transformHtml?: (url: string, html: string) => Promise<string>;
}

export declare function createApiApp(options?: CreateApiAppOptions): Express;
