import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, setPersistence } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-zedvevo-f9f6ad68-1d73-4159-a278-fde289e500de';
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
}, firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {});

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      recordAdminFirebaseError(error, OperationType.GET, 'test/connection');
    }
  }
}

testConnection();
