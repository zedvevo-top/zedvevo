export interface VaultAudioRecord {
  filename: string;
  url: string;
  blob: Blob;
  mimeType: string;
  size: number;
  originalName?: string;
  savedAt: number;
}

const DB_NAME = 'zedvevo_audio_vault';
const DB_VERSION = 1;
const STORE_NAME = 'audio_files';

function normalizeFilename(urlOrName: string): string {
  const cleaned = (urlOrName || '').trim().split('?')[0].split('#')[0];
  if (!cleaned) return '';
  const parts = cleaned.split('/');
  return (parts[parts.length - 1] || '').trim();
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'filename' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putAudioInVault(params: {
  filename: string;
  url?: string;
  blob: Blob;
  mimeType?: string;
  originalName?: string;
}): Promise<boolean> {
  const filename = normalizeFilename(params.filename || params.url || '');
  if (!filename || !params.blob || params.blob.size <= 0) return false;
  const db = await openVaultDb();
  if (!db) return false;
  const record: VaultAudioRecord = {
    filename,
    url: params.url || `/uploads/${filename}`,
    blob: params.blob,
    mimeType: params.mimeType || params.blob.type || 'audio/mpeg',
    size: params.blob.size,
    originalName: params.originalName,
    savedAt: Date.now(),
  };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function getAudioFromVault(urlOrFilename: string): Promise<VaultAudioRecord | null> {
  const filename = normalizeFilename(urlOrFilename);
  if (!filename) return null;
  const db = await openVaultDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(filename);
      req.onsuccess = () => {
        db.close();
        const res = req.result as VaultAudioRecord | undefined;
        resolve(res && res.blob && res.blob.size > 0 ? res : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function listVaultAudioRecords(): Promise<VaultAudioRecord[]> {
  const db = await openVaultDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = ((req.result || []) as VaultAudioRecord[]).filter(
          (r) => r && r.filename && r.blob && r.blob.size > 0
        );
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function getVaultStorageSummary(): Promise<{ count: number; totalBytes: number }> {
  const rows = await listVaultAudioRecords();
  const totalBytes = rows.reduce((sum, r) => sum + (r.size || r.blob?.size || 0), 0);
  return { count: rows.length, totalBytes };
}

export const putMediaInVault = putAudioInVault;
export const getMediaFromVault = getAudioFromVault;
