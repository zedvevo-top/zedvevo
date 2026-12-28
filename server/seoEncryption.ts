import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_CACHE = { buf: null as Buffer | null, sig: '' };
const EPHEMERAL_FALLBACK = crypto.randomBytes(32);

function resolveEncryptionKey(): Buffer {
  const raw =
    process.env['SEO_TOKEN_ENCRYPTION_KEY'] ||
    process.env['UPLOAD_AUTH_SECRET'] ||
    process.env['LIPILA_WEBHOOK_SECRET'] ||
    '';
  const sig = raw ? `env:${raw.slice(0, 8)}:${raw.length}` : 'ephemeral';
  if (KEY_CACHE.buf && KEY_CACHE.sig === sig) {
    return KEY_CACHE.buf;
  }
  const derived = raw
    ? crypto.createHash('sha256').update(`zedvevo-seo-v1:${raw}`, 'utf8').digest()
    : EPHEMERAL_FALLBACK;
  KEY_CACHE.buf = derived;
  KEY_CACHE.sig = sig;
  return derived;
}

export function isPersistentEncryptionKeyConfigured(): boolean {
  return Boolean(
    process.env['SEO_TOKEN_ENCRYPTION_KEY'] ||
      process.env['UPLOAD_AUTH_SECRET'] ||
      process.env['LIPILA_WEBHOOK_SECRET']
  );
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${enc.toString('base64url')}`;
}

export function decryptSecret(ciphertext: string | undefined | null): string | null {
  if (!ciphertext || typeof ciphertext !== 'string') return null;
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const [, ivB64, tagB64, dataB64] = parts;
    const key = resolveEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const data = Buffer.from(dataB64, 'base64url');
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(data), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

export function maskSecretTail(raw: string | undefined | null): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (s.length <= 6) return '••••••';
  return `••••${s.slice(-4)}`;
}
