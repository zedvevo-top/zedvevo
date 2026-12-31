// Disabled compatibility stubs for removed legacy catalog client code.
// All active database reads/writes execute exclusively against Supabase.

export const db = null as unknown as Record<string, unknown>;

export interface LegacyDocRef {
  path: string;
  id: string;
}

export interface LegacySnap {
  id: string;
  exists: () => boolean;
  data: () => any;
}

const EMPTY_SNAP: LegacySnap = {
  id: '',
  exists: () => false,
  data: () => undefined,
};

function disabled(): Promise<never> {
  return Promise.reject(new Error('Legacy database client is disabled; use Supabase.'));
}

export function collection(_db: unknown, ...segments: string[]): LegacyDocRef {
  const path = segments.join('/');
  return { path, id: segments[segments.length - 1] || '' };
}

export function doc(_dbOrRef: unknown, ...segments: string[]): LegacyDocRef {
  const path = segments.join('/');
  return { path, id: segments[segments.length - 1] || '' };
}

export function getDoc(_ref: unknown): Promise<LegacySnap> {
  return Promise.resolve(EMPTY_SNAP);
}

export function getDocFromServer(_ref: unknown): Promise<LegacySnap> {
  return Promise.resolve(EMPTY_SNAP);
}

export function getDocs(_q: unknown): Promise<{ docs: LegacySnap[]; empty: boolean; size: number; forEach: (cb: (d: LegacySnap) => void) => void }> {
  return Promise.resolve({ docs: [], empty: true, size: 0, forEach: () => {} });
}

export function setDoc(_ref: unknown, _data: unknown, _opts?: unknown): Promise<void> {
  return disabled();
}

export function updateDoc(_ref: unknown, _data: unknown): Promise<void> {
  return disabled();
}

export function deleteDoc(_ref: unknown): Promise<void> {
  return disabled();
}

export function query(ref: unknown, ..._constraints: unknown[]): unknown {
  return ref;
}

export function where(_field: string, _op: string, _val: unknown): unknown {
  return null;
}

export function limit(_n: number): unknown {
  return null;
}

export function onSnapshot(_refOrQ: unknown, _onNext: unknown, _onError?: unknown): () => void {
  return () => {};
}

export function serverTimestamp(): string {
  return new Date().toISOString();
}

export function increment(n: number): number {
  return n;
}

export function writeBatch(_db: unknown) {
  return {
    set: (_ref: unknown, _data: unknown, _opts?: unknown) => {},
    update: (_ref: unknown, _data: unknown) => {},
    delete: (_ref: unknown) => {},
    commit: (): Promise<void> => disabled(),
  };
}
