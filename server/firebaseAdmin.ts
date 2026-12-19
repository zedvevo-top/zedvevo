import fs from 'fs';
import path from 'path';
import { getApp, getApps, initializeApp, cert, type App, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
}

function readAppletConfig(): AppletFirebaseConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AppletFirebaseConfig;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // try next candidate
    }
  }
  return {};
}

const appletConfig = readAppletConfig();

export const RESOLVED_FIREBASE_PROJECT_ID =
  (process.env.FIREBASE_PROJECT_ID || appletConfig.projectId || 'gen-lang-client-0523194160').trim();

export const RESOLVED_FIRESTORE_DATABASE_ID =
  (process.env.FIREBASE_DATABASE_ID ||
    appletConfig.firestoreDatabaseId ||
    'ai-studio-zedvevo-4d0850e1-74ad-4e0c-8c67-5dcd997b2965').trim();

export const RESOLVED_FIREBASE_OAUTH_CLIENT_ID =
  (process.env.FIREBASE_OAUTH_CLIENT_ID || appletConfig.oAuthClientId || '').trim();

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const normalized = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = JSON.parse(normalized) as ServiceAccount & {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id || RESOLVED_FIREBASE_PROJECT_ID,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
      if (parsed.clientEmail && parsed.privateKey) {
        return {
          projectId: parsed.projectId || RESOLVED_FIREBASE_PROJECT_ID,
          clientEmail: parsed.clientEmail,
          privateKey: parsed.privateKey.replace(/\\n/g, '\n'),
        };
      }
    } catch (err) {
      console.warn('[firebaseAdmin] Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:', err);
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').trim();
  if (clientEmail && privateKey) {
    return {
      projectId: RESOLVED_FIREBASE_PROJECT_ID,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, '\n'),
    };
  }
  return null;
}

export interface AdminSdkStatus {
  initialized: boolean;
  credentialSource: 'service_account_env' | 'application_default' | 'unavailable';
  projectId: string;
  databaseId: string;
  lastError?: string;
}

let cachedApp: App | null = null;
let cachedDb: Firestore | null = null;
let lastAdminError: string | undefined;
let activeCredentialSource: AdminSdkStatus['credentialSource'] = 'unavailable';

export function getAdminApp(): App | null {
  if (cachedApp) return cachedApp;
  try {
    if (getApps().length > 0) {
      cachedApp = getApp();
      if (activeCredentialSource === 'unavailable') {
        activeCredentialSource = parseServiceAccountFromEnv() ? 'service_account_env' : 'application_default';
      }
      return cachedApp;
    }

    const serviceAccount = parseServiceAccountFromEnv();
    if (serviceAccount) {
      cachedApp = initializeApp({
        credential: cert(serviceAccount),
        projectId: serviceAccount.projectId || RESOLVED_FIREBASE_PROJECT_ID,
      });
      activeCredentialSource = 'service_account_env';
      return cachedApp;
    }

    // Never initialize ADC inside Vercel unless explicit service account credentials exist,
    // because Vercel has no GCP metadata server and would fail credential lookup at runtime.
    if (process.env.VERCEL && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      activeCredentialSource = 'unavailable';
      lastAdminError =
        'FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) is not set in Vercel environment variables.';
      return null;
    }

    cachedApp = initializeApp({
      projectId: RESOLVED_FIREBASE_PROJECT_ID,
    });
    activeCredentialSource = 'application_default';
    return cachedApp;
  } catch (err) {
    lastAdminError = err instanceof Error ? err.message : 'Firebase Admin initialization failed.';
    console.warn('[firebaseAdmin] Init error:', lastAdminError);
    return null;
  }
}

export function getAdminFirestore(): Firestore | null {
  if (cachedDb) return cachedDb;
  const app = getAdminApp();
  if (!app) return null;
  try {
    const dbId = RESOLVED_FIRESTORE_DATABASE_ID;
    cachedDb =
      dbId && dbId !== '(default)'
        ? getFirestore(app, dbId)
        : getFirestore(app);
    return cachedDb;
  } catch (err) {
    lastAdminError = err instanceof Error ? err.message : 'Failed to initialize Firestore Admin client.';
    console.warn('[firebaseAdmin] Firestore init error:', lastAdminError);
    return null;
  }
}

export function recordAdminSdkFailure(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  lastAdminError = msg;
  return msg;
}

export function getAdminSdkStatus(): AdminSdkStatus {
  const db = getAdminFirestore();
  return {
    initialized: Boolean(db),
    credentialSource: activeCredentialSource,
    projectId: RESOLVED_FIREBASE_PROJECT_ID,
    databaseId: RESOLVED_FIRESTORE_DATABASE_ID,
    ...(lastAdminError ? { lastError: lastAdminError } : {}),
  };
}
