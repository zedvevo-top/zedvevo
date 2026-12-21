import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  memoryLocalCache,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-zedvevo-4d0850e1-74ad-4e0c-8c67-5dcd997b2965';

function createFirestoreClient(): Firestore {
  const settings =
    typeof window !== 'undefined'
      ? {
          experimentalAutoDetectLongPolling: true,
          ignoreUndefinedProperties: true,
          localCache: memoryLocalCache(),
        }
      : {
          ignoreUndefinedProperties: true,
          localCache: memoryLocalCache(),
        };
  return initializeFirestore(app, settings, firestoreDatabaseId);
}

function createPersistentAuthClient(): Auth {
  if (typeof window === 'undefined') {
    return getAuth(app);
  }
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    });
  } catch {
    return getAuth(app);
  }
}

export const db = createFirestoreClient();
export const auth = createPersistentAuthClient();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  timestamp?: string;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let isAdminDiagnosticMode = false;
const adminFirebaseLogs: FirestoreErrorInfo[] = [];

export function setFirebaseAdminDiagnosticMode(enabled: boolean): void {
  isAdminDiagnosticMode = Boolean(enabled);
}

export function getIsAdminDiagnosticMode(): boolean {
  return isAdminDiagnosticMode;
}

export function getAdminFirebaseLogs(): FirestoreErrorInfo[] {
  return [...adminFirebaseLogs];
}

export function clearAdminFirebaseLogs(): void {
  adminFirebaseLogs.length = 0;
}

function buildErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    timestamp: new Date().toISOString(),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
}

export function recordAdminFirebaseError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildErrorInfo(error, operationType, path);
  adminFirebaseLogs.unshift(errInfo);
  if (adminFirebaseLogs.length > 50) {
    adminFirebaseLogs.length = 50;
  }
  if (isAdminDiagnosticMode) {
    console.error('Admin Firestore Diagnostic:', JSON.stringify(errInfo));
  }
  return errInfo;
}

export function reportFirestoreListenerError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  recordAdminFirebaseError(error, operationType, path);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = recordAdminFirebaseError(error, operationType, path);
  if (isAdminDiagnosticMode) {
    throw new Error(JSON.stringify(errInfo));
  }
  throw new Error('Unable to save changes right now. Please try again.');
}

async function runConnectionProbe(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (retryError) {
        if (
          retryError instanceof Error &&
          retryError.message.includes('the client is offline') &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          recordAdminFirebaseError(retryError, OperationType.GET, 'test/connection');
        }
      }
    }
  }
}

function testConnection() {
  // Firestore catalog is disconnected in favor of Supabase as the primary real-time database.
  // Skipping startup getDocFromServer prevents unnecessary Firebase 429 quota errors.
  void runConnectionProbe;
}

testConnection();

