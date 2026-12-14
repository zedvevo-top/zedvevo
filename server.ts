import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const execFileAsync = promisify(execFile);

interface AuthenticatedRequest extends Request {
  uid?: string;
  userEmail?: string;
}

const PORT = Number(process.env.PORT || 3000);
const ADMIN_EMAILS = new Set([
  'songiezkuchalo@gmail.com',
  'topkuchalo@gmail.com',
  'aluyetaxizambia@gmail.com',
]);
function isAdminEmail(email?: string): boolean {
  return Boolean(email && ADMIN_EMAILS.has(email.trim().toLowerCase()));
}
const UPLOAD_FEE_ZMW = 12;
const ALLOWED_MOBILE_MONEY_METHODS = ['MTN Mobile Money', 'Airtel Money', 'Zamtel Money'] as const;
type MobileMoneyMethod = (typeof ALLOWED_MOBILE_MONEY_METHODS)[number];

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DATA_DIR = path.resolve(process.cwd(), '.zedvevo-data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const LEDGER_FILE = path.resolve(DATA_DIR, 'lipila-ledger.json');
const SIGNING_KEY_FILE = path.resolve(DATA_DIR, 'signing.key');

function getUploadSigningSecret(): string {
  const fromEnv =
    process.env.UPLOAD_AUTH_SECRET || process.env.LIPILA_WEBHOOK_SECRET || process.env.LIPILA_API_SECRET || '';
  if (fromEnv.trim()) return fromEnv.trim();
  try {
    if (fs.existsSync(SIGNING_KEY_FILE)) {
      const saved = fs.readFileSync(SIGNING_KEY_FILE, 'utf8').trim();
      if (saved.length >= 32) return saved;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SIGNING_KEY_FILE, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const UPLOAD_SIGNING_SECRET = getUploadSigningSecret();

type LipilaPaymentStatus =
  | 'pending'
  | 'paid'
  | 'insufficient_funds'
  | 'declined'
  | 'cancelled'
  | 'timeout'
  | 'failed';

interface LipilaLedgerTransaction {
  id: string;
  paymentReference: string;
  providerTransactionId?: string;
  userId: string;
  userEmail: string;
  uploadId: string;
  uploadType: 'song' | 'video';
  amount: number;
  currency: 'ZMW';
  paymentMethod: MobileMoneyMethod;
  phoneNumber: string;
  status: LipilaPaymentStatus;
  statusMessage?: string;
  merchantAccount?: string;
  merchantInstructions?: string;
  gatewayResponse?: unknown;
  uploadAuthProof?: string;
  consumedByMedia?: boolean;
  mediaProcessingFailed?: boolean;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
}

interface LipilaWebhookLog {
  id: string;
  dedupeKey: string;
  paymentReference: string;
  providerTransactionId?: string;
  eventType: string;
  status: string;
  verified: boolean;
  payload: unknown;
  receivedAt: string;
}

interface LipilaLedgerStore {
  transactions: Record<string, LipilaLedgerTransaction>;
  webhooks: LipilaWebhookLog[];
}

function readLedger(): LipilaLedgerStore {
  try {
    if (!fs.existsSync(LEDGER_FILE)) {
      return { transactions: {}, webhooks: [] };
    }
    const raw = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8')) as Partial<LipilaLedgerStore>;
    return {
      transactions: raw.transactions && typeof raw.transactions === 'object' ? raw.transactions : {},
      webhooks: Array.isArray(raw.webhooks) ? raw.webhooks : [],
    };
  } catch {
    return { transactions: {}, webhooks: [] };
  }
}

function writeLedger(store: LipilaLedgerStore) {
  const tmpFile = `${LEDGER_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, LEDGER_FILE);
}

interface UploadAuthTokenPayload {
  paymentReference: string;
  uploadId: string;
  uploadType: 'song' | 'video';
  userId: string;
  providerTransactionId: string;
  amount: number;
  currency: 'ZMW';
  verifiedAt: string;
}

function mintUploadAuthToken(payload: UploadAuthTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', UPLOAD_SIGNING_SECRET).update(encoded).digest('hex');
  return `${encoded}.${sig}`;
}

function verifyUploadAuthToken(
  token: unknown,
  expectedUserId: string,
  expectedUploadType: 'song' | 'video'
): { ok: boolean; error?: string; payload?: UploadAuthTokenPayload; tx?: LipilaLedgerTransaction } {
  if (typeof token !== 'string' || !token.includes('.')) {
    return { ok: false, error: 'A verified K12 payment receipt is required before uploading.' };
  }
  const [encoded, providedSig] = token.split('.');
  if (!encoded || !providedSig) {
    return { ok: false, error: 'Invalid payment verification token.' };
  }
  const expectedSig = crypto.createHmac('sha256', UPLOAD_SIGNING_SECRET).update(encoded).digest('hex');
  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return { ok: false, error: 'Payment authorization signature could not be verified.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as UploadAuthTokenPayload;
    if (
      parsed.userId !== expectedUserId ||
      parsed.uploadType !== expectedUploadType ||
      parsed.amount !== UPLOAD_FEE_ZMW ||
      parsed.currency !== 'ZMW' ||
      !parsed.paymentReference ||
      !parsed.providerTransactionId
    ) {
      return { ok: false, error: 'Payment proof does not match this upload or K12 fee.' };
    }
    const ledger = readLedger();
    const tx = ledger.transactions[parsed.paymentReference];
    if (!tx || tx.userId !== expectedUserId || tx.status !== 'paid' || !tx.verifiedAt) {
      return { ok: false, error: 'Payment has not been verified by Lipila yet.' };
    }
    if (tx.consumedByMedia && !tx.mediaProcessingFailed) {
      return { ok: false, error: 'This K12 payment receipt has already been used for a completed upload.' };
    }
    return { ok: true, payload: parsed, tx };
  } catch {
    return { ok: false, error: 'Malformed payment authorization proof.' };
  }
}

function normalizeZambianMobile(raw: string): string | null {
  const digits = raw.replace(/[\s\-().+]/g, '');
  if (/^260(9[567]|7[567])\d{7}$/.test(digits)) return digits;
  if (/^0(9[567]|7[567])\d{7}$/.test(digits)) return `260${digits.slice(1)}`;
  if (/^(9[567]|7[567])\d{7}$/.test(digits)) return `260${digits}`;
  return null;
}

function mapMethodToLipilaType(method: MobileMoneyMethod): string {
  if (method === 'MTN Mobile Money') return 'MTN';
  if (method === 'Airtel Money') return 'AIRTEL';
  return 'ZAMTEL';
}

function classifyLipilaGatewayStatus(rawStatus: unknown, rawMessage: unknown): LipilaPaymentStatus {
  const statusStr = String(rawStatus || '').trim().toLowerCase();
  const msgStr = String(rawMessage || '').trim().toLowerCase();
  const combined = `${statusStr} ${msgStr}`;

  if (
    combined.includes('insufficient') ||
    combined.includes('low balance') ||
    combined.includes('not enough funds') ||
    combined.includes('not enough balance') ||
    combined.includes('balance too low')
  ) {
    return 'insufficient_funds';
  }
  if (combined.includes('cancel') || combined.includes('aborted')) {
    return 'cancelled';
  }
  if (combined.includes('timeout') || combined.includes('timed out') || combined.includes('expired')) {
    return 'timeout';
  }
  if (combined.includes('declin') || combined.includes('reject') || combined.includes('denied')) {
    return 'declined';
  }
  if (
    statusStr === 'paid' ||
    statusStr === 'success' ||
    statusStr === 'successful' ||
    statusStr === 'completed' ||
    statusStr === 'complete' ||
    statusStr === 'settled' ||
    statusStr === 'approved'
  ) {
    return 'paid';
  }
  if (
    statusStr === 'pending' ||
    statusStr === 'processing' ||
    statusStr === 'initiated' ||
    statusStr === 'created' ||
    statusStr === 'queued'
  ) {
    return 'pending';
  }
  if (statusStr === 'failed' || statusStr === 'error' || combined.includes('fail')) {
    return 'failed';
  }
  return 'pending';
}

// Load Firebase projectId (for ID token verification only — no IAM required)
let firebaseProjectId = '';
let firebaseOAuthClientId = '';
try {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    firebaseProjectId = parsed.projectId || '';
    firebaseOAuthClientId = parsed.oAuthClientId || '';
  }
} catch {
  // Handled gracefully if config is missing
}

const adminApp =
  firebaseProjectId && firebaseProjectId !== 'remixed-project-id'
    ? getApps().length
      ? getApp()
      : initializeApp({ projectId: firebaseProjectId })
    : null;

async function extractOptionalAuth(req: AuthenticatedRequest): Promise<void> {
  try {
    if (!adminApp) return;
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return;
    const decoded = await getAuth(adminApp).verifyIdToken(match[1]);
    if (decoded.email_verified) {
      req.uid = decoded.uid;
      req.userEmail = decoded.email;
    }
  } catch {
    // Public fallback if token invalid
  }
}

async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!adminApp) {
      res.status(503).json({ error: 'Authentication service is not configured.' });
      return;
    }
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const decoded = await getAuth(adminApp).verifyIdToken(match[1]);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Verified email required. Please verify your email address first.' });
      return;
    }
    req.uid = decoded.uid;
    req.userEmail = decoded.email;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

// Allowed MIME types and extensions for device uploads
const ALLOWED_UPLOAD_TYPES: Record<string, { ext: string; category: 'audio' | 'video' | 'image' }> = {
  'audio/mpeg': { ext: '.mp3', category: 'audio' },
  'audio/mp3': { ext: '.mp3', category: 'audio' },
  'audio/x-mp3': { ext: '.mp3', category: 'audio' },
  'audio/wav': { ext: '.wav', category: 'audio' },
  'audio/x-wav': { ext: '.wav', category: 'audio' },
  'audio/wave': { ext: '.wav', category: 'audio' },
  'audio/flac': { ext: '.flac', category: 'audio' },
  'audio/x-flac': { ext: '.flac', category: 'audio' },
  'audio/ogg': { ext: '.ogg', category: 'audio' },
  'audio/mp4': { ext: '.m4a', category: 'audio' },
  'audio/m4a': { ext: '.m4a', category: 'audio' },
  'audio/x-m4a': { ext: '.m4a', category: 'audio' },
  'audio/aac': { ext: '.aac', category: 'audio' },
  'audio/x-aac': { ext: '.aac', category: 'audio' },
  'audio/webm': { ext: '.webm', category: 'audio' },
  'video/mp4': { ext: '.mp4', category: 'video' },
  'video/quicktime': { ext: '.mov', category: 'video' },
  'video/webm': { ext: '.webm', category: 'video' },
  'image/jpeg': { ext: '.jpg', category: 'image' },
  'image/jpg': { ext: '.jpg', category: 'image' },
  'image/png': { ext: '.png', category: 'image' },
  'image/webp': { ext: '.webp', category: 'image' },
};

const UPLOAD_MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const allowed = ALLOWED_UPLOAD_TYPES[file.mimetype];
    const safeExt = allowed ? allowed.ext : '.bin';
    const uniqueName = `${crypto.randomUUID()}${safeExt}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB max
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_UPLOAD_TYPES[file.mimetype]) {
      cb(new Error(`Unsupported file format (${file.mimetype}). Allowed: MP3, WAV, FLAC, M4A, MP4, MOV, WEBM, JPG, PNG, WEBP.`));
      return;
    }
    cb(null, true);
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'zedvevo-backend', timestamp: new Date().toISOString() });
  });

  // Serve uploaded device media safely with Range support and explicit MIME types for audio/video seeking
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      dotfiles: 'deny',
      index: false,
      setHeaders: (res, filePath) => {
        const ext = path.extname(filePath).toLowerCase();
        const explicitMime = UPLOAD_MIME_BY_EXT[ext];
        if (explicitMime) {
          res.setHeader('Content-Type', explicitMime);
        }
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      },
    })
  );
  // Prevent missing /uploads/* files from falling through to the SPA HTML fallback (which causes audio NotSupportedError)
  app.use('/uploads', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Media file not found on server.' });
  });

  const OFFICIAL_YT_HANDLE = (process.env.YOUTUBE_OFFICIAL_HANDLE || '@ZedvevoVideos').trim();
  const OFFICIAL_YT_HANDLE_BARE = OFFICIAL_YT_HANDLE.replace(/^@/, '');

  interface OfficialYouTubeSession {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    channelId: string;
    channelHandle: string;
    channelTitle: string;
    avatarUrl: string;
    subscriberCount: number;
    videoCount: number;
    uploadsPlaylistId: string;
    verifiedAt: string;
    connectedByEmail: string;
  }

  let officialYouTubeSession: OfficialYouTubeSession | null = null;
  const seenUploadFileHashes = new Set<string>();

  async function refreshOfficialTokenIfNeeded(): Promise<string> {
    if (
      officialYouTubeSession?.accessToken &&
      officialYouTubeSession.expiresAt > Date.now() + 60_000
    ) {
      return officialYouTubeSession.accessToken;
    }
    const refreshToken =
      officialYouTubeSession?.refreshToken || process.env.YOUTUBE_OFFICIAL_REFRESH_TOKEN || '';
    const clientId = process.env.YOUTUBE_OAUTH_CLIENT_ID || firebaseOAuthClientId || '';
    const clientSecret = process.env.YOUTUBE_OAUTH_CLIENT_SECRET || '';

    if (refreshToken && clientId && clientSecret) {
      try {
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
          }).toString(),
        });
        const tokenData = await tokenRes.json().catch(() => ({}));
        if (tokenRes.ok && tokenData?.access_token) {
          const expiresIn = Number(tokenData.expires_in || 3600);
          if (officialYouTubeSession) {
            officialYouTubeSession.accessToken = tokenData.access_token;
            officialYouTubeSession.expiresAt = Date.now() + expiresIn * 1000;
          } else {
            // Hydrate session info for preconfigured refresh token
            const verified = await verifyAccountOwnsOfficialChannel(tokenData.access_token, 'server-env');
            if (verified.ok && verified.session) {
              officialYouTubeSession = {
                ...verified.session,
                refreshToken,
                expiresAt: Date.now() + expiresIn * 1000,
              };
            }
          }
          return tokenData.access_token as string;
        }
      } catch {
        // Fall through to existing access token if available
      }
    }

    return officialYouTubeSession?.accessToken || '';
  }

  async function verifyAccountOwnsOfficialChannel(
    ytToken: string,
    connectedByEmail: string
  ): Promise<{ ok: boolean; error?: string; status?: number; session?: OfficialYouTubeSession }> {
    const mineRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&mine=true',
      { headers: { Authorization: `Bearer ${ytToken}` } }
    );
    const mineData = await mineRes.json().catch(() => ({}));
    if (!mineRes.ok) {
      return {
        ok: false,
        status: mineRes.status,
        error: mineData?.error?.message || 'Google account rejected YouTube Data API authorization.',
      };
    }

    const mineChannels = Array.isArray(mineData?.items) ? mineData.items : [];
    if (mineChannels.length === 0) {
      return {
        ok: false,
        status: 404,
        error: 'No YouTube channel found on the authorized Google account.',
      };
    }

    // Look up the public @ZedvevoVideos channel ID to verify actual ownership/management
    const apiKey = process.env.YOUTUBE_API_KEY || '';
    const officialLookupUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
    officialLookupUrl.searchParams.set('part', 'id,snippet,contentDetails,statistics');
    officialLookupUrl.searchParams.set('forHandle', OFFICIAL_YT_HANDLE_BARE);
    if (apiKey) officialLookupUrl.searchParams.set('key', apiKey);

    const officialRes = await fetch(officialLookupUrl.toString(), {
      headers: { Authorization: `Bearer ${ytToken}` },
    });
    const officialData = await officialRes.json().catch(() => ({}));
    const officialChannel = Array.isArray(officialData?.items) ? officialData.items[0] : null;

    const matchedChannel = mineChannels.find((ch: { id?: string; snippet?: { customUrl?: string } }) => {
      if (officialChannel?.id && ch.id === officialChannel.id) return true;
      const custom = (ch.snippet?.customUrl || '').trim().toLowerCase();
      return custom === `@${OFFICIAL_YT_HANDLE_BARE.toLowerCase()}` || custom === OFFICIAL_YT_HANDLE_BARE.toLowerCase();
    });

    if (!matchedChannel) {
      const signedInTitle = mineChannels[0]?.snippet?.title || 'Unknown Channel';
      const signedInCustom = mineChannels[0]?.snippet?.customUrl || mineChannels[0]?.id || '';
      return {
        ok: false,
        status: 403,
        error: `Connected Google account manages "${signedInTitle}" (${signedInCustom}), not ${OFFICIAL_YT_HANDLE}. Please sign in with the Google / Brand Account that owns ${OFFICIAL_YT_HANDLE}.`,
      };
    }

    return {
      ok: true,
      session: {
        accessToken: ytToken,
        refreshToken: process.env.YOUTUBE_OFFICIAL_REFRESH_TOKEN || '',
        expiresAt: Date.now() + 55 * 60 * 1000,
        channelId: matchedChannel.id,
        channelHandle: `@${OFFICIAL_YT_HANDLE_BARE}`,
        channelTitle: matchedChannel.snippet?.title || 'Zedvevo Videos',
        avatarUrl:
          matchedChannel.snippet?.thumbnails?.high?.url ||
          matchedChannel.snippet?.thumbnails?.default?.url ||
          '',
        subscriberCount: Number(matchedChannel.statistics?.subscriberCount || 0),
        videoCount: Number(matchedChannel.statistics?.videoCount || 0),
        uploadsPlaylistId: matchedChannel.contentDetails?.relatedPlaylists?.uploads || '',
        verifiedAt: new Date().toISOString(),
        connectedByEmail,
      },
    };
  }

  // Scoped Integration Configuration Status (only verified admin sees full gateway & API configuration)
  app.get('/api/integrations/status', async (req: AuthenticatedRequest, res: Response) => {
    await extractOptionalAuth(req);
    const isAdminCaller = isAdminEmail(req.userEmail);
    const lipilaConfigured = Boolean(process.env.LIPILA_API_KEY && process.env.LIPILA_API_SECRET);

    if (!isAdminCaller) {
      res.json({
        lipila: {
          configured: lipilaConfigured,
          provider: 'Lipila.io',
        },
        youtube: {
          oauthClientConfigured: false,
          apiKeyConfigured: false,
        },
        officialYouTube: {
          connected: Boolean(officialYouTubeSession?.accessToken),
          channelVerified: Boolean(officialYouTubeSession?.channelId),
          channelHandle: '',
          channelTitle: 'Zedvevo Videos',
        },
        facebook: { configured: false },
        tiktok: { configured: false },
        spotify: { configured: false },
        boomplay: { configured: false },
        adsterra: { configured: false },
      });
      return;
    }

    res.json({
      lipila: {
        configured: lipilaConfigured,
        provider: 'Lipila.io',
      },
      youtube: {
        oauthClientConfigured: Boolean(firebaseOAuthClientId || process.env.YOUTUBE_OAUTH_CLIENT_ID),
        apiKeyConfigured: Boolean(process.env.YOUTUBE_API_KEY),
      },
      officialYouTube: {
        connected: Boolean(officialYouTubeSession?.accessToken),
        channelVerified: Boolean(officialYouTubeSession?.channelId),
        channelHandle: `@${OFFICIAL_YT_HANDLE_BARE}`,
        channelTitle: officialYouTubeSession?.channelTitle || 'Zedvevo Videos',
      },
      facebook: {
        configured: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
      },
      tiktok: {
        configured: Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
      },
      spotify: {
        configured: false,
        note: 'Requires authorized aggregator/distributor partner route (Spotify Web API does not accept direct track uploads).',
      },
      boomplay: {
        configured: Boolean(process.env.BOOMPLAY_PARTNER_KEY),
      },
      adsterra: {
        configured: Boolean(process.env.ADSTERRA_API_KEY),
      },
    });
  });

  // Device Media Upload Endpoint (Audio, Video, Artwork, Avatar)
  app.post('/api/upload', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'File upload rejected.';
        res.status(400).json({ error: message });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file selected from device.' });
        return;
      }
      const resolvedPath = path.resolve(UPLOADS_DIR, req.file.filename);
      if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }
      const info = ALLOWED_UPLOAD_TYPES[req.file.mimetype];
      res.json({
        url: `/uploads/${req.file.filename}`,
        filename: req.file.filename,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
        category: info ? info.category : 'other',
      });
    });
  });

  // Helper: safely resolve a /uploads/<filename> URL inside UPLOADS_DIR (blocks path traversal)
  function resolveUploadUrlPath(mediaUrl: unknown): string | null {
    if (typeof mediaUrl !== 'string' || !mediaUrl.startsWith('/uploads/')) return null;
    const filename = path.basename(mediaUrl.slice('/uploads/'.length));
    if (!filename || filename === '.' || filename === '..' || filename.includes('..')) return null;
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
    if (!fs.existsSync(resolved)) return null;
    return resolved;
  }

  async function probeAudioDuration(filePath: string): Promise<number> {
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ]);
      const val = parseFloat(stdout.trim());
      return Number.isFinite(val) && val > 0 ? val : 0;
    } catch {
      return 0;
    }
  }

  function formatSecondsClock(totalSec: number): string {
    const clean = Math.max(1, Math.round(totalSec));
    const mins = Math.floor(clean / 60);
    const secs = clean % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  // Generate a clean built-in studio chime jingle if admin wants an instant starter official jingle
  app.post('/api/audio/generate-default-jingle', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isAdminEmail(req.userEmail)) {
      res.status(403).json({ error: 'Only verified administrators can generate the official jingle.' });
      return;
    }
    const outName = `jingle_${crypto.randomUUID()}.mp3`;
    const outPath = path.resolve(UPLOADS_DIR, outName);
    if (!outPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid destination path.' });
      return;
    }
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=523.25:duration=0.45',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=659.25:duration=0.45',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=783.99:duration=0.9',
        '-filter_complex',
        '[0:a]afade=t=in:st=0:d=0.03,afade=t=out:st=0.25:d=0.2[a0];[1:a]adelay=220:all=1,afade=t=in:st=0:d=0.03,afade=t=out:st=0.25:d=0.2[a1];[2:a]adelay=440:all=1,afade=t=in:st=0:d=0.04,afade=t=out:st=0.45:d=0.45[a2];[a0][a1][a2]amix=inputs=3:duration=longest:normalize=0,volume=0.55[out]',
        '-map',
        '[out]',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '192k',
        '-metadata',
        'title=Zedvevo Official Jingle',
        '-metadata',
        'artist=Zedvevo',
        outPath,
      ]);
      res.json({
        url: `/uploads/${outName}`,
        filename: outName,
      });
    } catch {
      res.status(500).json({ error: 'Failed to synthesize studio jingle with FFmpeg.' });
    }
  });

  // Automatic Zedvevo Jingle Audio Processing Pipeline (FFmpeg physical mixing + ID3 metadata/artwork)
  app.post('/api/audio/process-jingle', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const {
      originalAudioUrl,
      coverUrl,
      title,
      artistName,
      album,
      jingleUrl,
      enabled = true,
      position = 'beginning',
      offsetSec = 0,
      volume = 0.9,
      uploadAuthToken,
      mode,
    } = req.body || {};

    const isAdminReprocess = mode === 'admin_reprocess' && isAdminEmail(req.userEmail);
    let verifiedPaymentRef: string | null = null;
    if (!isAdminReprocess) {
      const proofCheck = verifyUploadAuthToken(uploadAuthToken, req.uid || '', 'song');
      if (!proofCheck.ok || !proofCheck.payload) {
        res.status(402).json({ error: proofCheck.error || 'K12 payment verification is required before song processing.' });
        return;
      }
      verifiedPaymentRef = proofCheck.payload.paymentReference;
    }

    const originalPath = resolveUploadUrlPath(originalAudioUrl);
    if (!originalPath) {
      res.status(400).json({ error: 'Valid uploaded original audio file in /uploads/ is required.' });
      return;
    }

    const safeTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 160) : 'Zedvevo Track';
    const safeArtist = typeof artistName === 'string' && artistName.trim() ? artistName.trim().slice(0, 120) : 'Zedvevo Artist';
    const safeAlbum = typeof album === 'string' && album.trim() ? album.trim().slice(0, 120) : 'Zedvevo Release';
    const safePosition = position === 'end' ? 'end' : 'beginning';
    const safeOffset = Number.isFinite(Number(offsetSec)) ? Math.max(0, Math.min(30, Number(offsetSec))) : 0;
    const safeVolume = Number.isFinite(Number(volume)) ? Math.max(0.1, Math.min(1.5, Number(volume))) : 0.9;

    const coverPath = resolveUploadUrlPath(coverUrl);
    const hasCompatibleCover = Boolean(
      coverPath && ['.jpg', '.jpeg', '.png'].includes(path.extname(coverPath).toLowerCase())
    );

    const outFilename = `branded_${crypto.randomUUID()}.mp3`;
    const outPath = path.resolve(UPLOADS_DIR, outFilename);
    if (!outPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid branded output destination.' });
      return;
    }

    try {
      const originalDuration = await probeAudioDuration(originalPath);
      const jinglePath = enabled ? resolveUploadUrlPath(jingleUrl) : null;

      if (enabled && !jinglePath) {
        res.status(200).json({
          status: 'pending_jingle',
          jingleApplied: false,
          originalAudioUrl,
          brandedAudioUrl: '',
          durationSec: Math.round(originalDuration),
          duration: formatSecondsClock(originalDuration),
          message:
            'Official Zedvevo jingle file is not configured yet. Saved as unprocessed draft; download and public release stay locked until branded.',
        });
        return;
      }

      const args: string[] = ['-y', '-i', originalPath];
      let jingleInputIdx = -1;
      let coverInputIdx = -1;

      if (enabled && jinglePath) {
        jingleInputIdx = 1;
        args.push('-i', jinglePath);
      }
      if (hasCompatibleCover && coverPath) {
        coverInputIdx = jingleInputIdx === 1 ? 2 : 1;
        args.push('-i', coverPath);
      }

      if (enabled && jinglePath) {
        const jingleDuration = await probeAudioDuration(jinglePath);
        let delayMs = Math.round(safeOffset * 1000);
        if (safePosition === 'end') {
          const anchorSec = Math.max(0, originalDuration - Math.min(jingleDuration || 2, originalDuration) - safeOffset);
          delayMs = Math.round(anchorSec * 1000);
        }

        const filterGraph = `[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${safeVolume.toFixed(
          2
        )},adelay=${delayMs}:all=1[j];[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[m];[m][j]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[aout]`;

        args.push('-filter_complex', filterGraph, '-map', '[aout]');
      } else {
        args.push('-map', '0:a');
      }

      if (coverInputIdx !== -1) {
        args.push('-map', `${coverInputIdx}:v`, '-c:v', 'copy', '-disposition:v', 'attached_pic');
      }

      args.push(
        '-c:a',
        'libmp3lame',
        '-b:a',
        '256k',
        '-id3v2_version',
        '3',
        '-metadata',
        `title=${safeTitle}`,
        '-metadata',
        `artist=${safeArtist}`,
        '-metadata',
        `album=${safeAlbum}`,
        '-metadata',
        `comment=${enabled && jinglePath ? 'Zedvevo Branded Audio' : 'Zedvevo Audio'}`,
        outPath
      );

      await execFileAsync('ffmpeg', args, { timeout: 120_000 });
      const finalDuration = (await probeAudioDuration(outPath)) || originalDuration;

      if (verifiedPaymentRef) {
        const ledger = readLedger();
        const tx = ledger.transactions[verifiedPaymentRef];
        if (tx) {
          tx.consumedByMedia = true;
          tx.mediaProcessingFailed = false;
          tx.updatedAt = new Date().toISOString();
          writeLedger(ledger);
        }
      }

      res.json({
        status: 'completed',
        jingleApplied: Boolean(enabled && jinglePath),
        originalAudioUrl,
        brandedAudioUrl: `/uploads/${outFilename}`,
        durationSec: Math.round(finalDuration),
        duration: formatSecondsClock(finalDuration),
        message:
          enabled && jinglePath
            ? `Branded audio created with Zedvevo jingle at ${safePosition}.`
            : 'Audio processed and packaged without jingle (jingle branding disabled).',
      });
    } catch {
      if (verifiedPaymentRef) {
        const ledger = readLedger();
        const tx = ledger.transactions[verifiedPaymentRef];
        if (tx) {
          tx.mediaProcessingFailed = true;
          tx.consumedByMedia = false;
          tx.updatedAt = new Date().toISOString();
          writeLedger(ledger);
        }
      }
      res.status(500).json({ error: 'Server audio processing failed while mixing the Zedvevo jingle. Your K12 payment receipt remains valid to retry without paying again.' });
    }
  });

  // Safe Branded Audio Download Endpoint (serves physically mixed file with Content-Disposition: attachment)
  app.get('/api/audio/download', (req: Request, res: Response) => {
    const fileParam = typeof req.query.file === 'string' ? req.query.file : '';
    const titleParam = typeof req.query.name === 'string' ? req.query.name : 'Zedvevo-Track';
    const resolved = resolveUploadUrlPath(fileParam);
    if (!resolved) {
      res.status(404).json({ error: 'Audio file not found.' });
      return;
    }
    const base = path.basename(resolved);
    if (!base.startsWith('branded_')) {
      res.status(403).json({ error: 'Only processed Zedvevo branded audio files can be downloaded.' });
      return;
    }
    const cleanDownloadName = titleParam.replace(/[^a-zA-Z0-9._\-\s]/g, '').trim().slice(0, 100) || 'Zedvevo-Track';
    res.setHeader('Content-Disposition', `attachment; filename="${cleanDownloadName}.mp3"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  });

  async function queryLipilaGatewayTransaction(referenceId: string): Promise<{
    ok: boolean;
    httpStatus: number;
    status: LipilaPaymentStatus;
    providerTransactionId: string;
    amount: number;
    currency: string;
    message: string;
    raw: unknown;
  }> {
    const apiKey = process.env.LIPILA_API_KEY || '';
    const apiSecret = process.env.LIPILA_API_SECRET || '';
    const baseUrl = (process.env.LIPILA_BASE_URL || 'https://lipila-prod.herokuapp.com/api/v1').replace(/\/$/, '');

    const candidates = [
      `${baseUrl}/collections/status/${encodeURIComponent(referenceId)}`,
      `${baseUrl}/collections/${encodeURIComponent(referenceId)}`,
      `${baseUrl}/transactions/${encodeURIComponent(referenceId)}`,
    ];

    let lastHttpStatus = 502;
    let lastData: Record<string, unknown> = {};
    for (const url of candidates) {
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'x-api-secret': apiSecret,
          },
        });
        lastHttpStatus = res.status;
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        lastData = data;
        if (res.ok && data && typeof data === 'object') {
          const payloadObj =
            data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
          const rawStatus = payloadObj.status || payloadObj.transactionStatus || data.status || '';
          const rawMsg =
            payloadObj.message || payloadObj.reason || payloadObj.statusReason || data.message || '';
          const mapped = classifyLipilaGatewayStatus(rawStatus, rawMsg);
          const providerTransactionId = String(
            payloadObj.transactionId || payloadObj.externalId || payloadObj.id || payloadObj.referenceId || ''
          );
          const verifiedAmount = Number(payloadObj.amount ?? UPLOAD_FEE_ZMW);
          const verifiedCurrency = String(payloadObj.currency || 'ZMW').toUpperCase();
          return {
            ok: true,
            httpStatus: res.status,
            status: mapped,
            providerTransactionId,
            amount: verifiedAmount,
            currency: verifiedCurrency,
            message: String(rawMsg || rawStatus || 'Status retrieved from Lipila.'),
            raw: data,
          };
        }
        if (res.status === 404) {
          continue;
        }
      } catch {
        // try next endpoint candidate
      }
    }

    return {
      ok: false,
      httpStatus: lastHttpStatus,
      status: 'pending',
      providerTransactionId: '',
      amount: 0,
      currency: 'ZMW',
      message: String(lastData?.message || 'Unable to verify payment status with Lipila at this moment.'),
      raw: lastData,
    };
  }

  // Real Lipila.io K12 Mobile Money Payment Initiation (No fake/simulated success!)
  app.post('/api/payments/lipila/initiate', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const apiKey = process.env.LIPILA_API_KEY;
    const apiSecret = process.env.LIPILA_API_SECRET;
    const baseUrl = (process.env.LIPILA_BASE_URL || 'https://lipila-prod.herokuapp.com/api/v1').replace(/\/$/, '');

    const { uploadType, uploadId, phoneNumber, method, narration } = req.body || {};
    if (uploadType !== 'song' && uploadType !== 'video') {
      res.status(400).json({ error: 'Upload type must be song or video.' });
      return;
    }
    if (typeof uploadId !== 'string' || !uploadId.trim()) {
      res.status(400).json({ error: 'A valid upload session ID is required.' });
      return;
    }
    if (!ALLOWED_MOBILE_MONEY_METHODS.includes(method)) {
      res.status(400).json({
        error: 'Only Mobile Money networks (MTN Mobile Money, Airtel Money, or Zamtel Money) are accepted.',
      });
      return;
    }
    const normalizedPhone = typeof phoneNumber === 'string' ? normalizeZambianMobile(phoneNumber) : null;
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Enter a valid Zambian Mobile Money number (e.g. 097xxxxxxx, 096xxxxxxx, or 095xxxxxxx).',
      });
      return;
    }

    // Check existing ledger to prevent double charging if already paid for this uploadId
    const ledger = readLedger();
    const existingPaid = Object.values(ledger.transactions).find(
      (t) =>
        t.userId === req.uid &&
        t.uploadId === uploadId.trim() &&
        t.uploadType === uploadType &&
        t.status === 'paid' &&
        (!t.consumedByMedia || t.mediaProcessingFailed)
    );
    if (existingPaid && existingPaid.uploadAuthProof) {
      res.json({
        configured: true,
        alreadyPaid: true,
        status: 'paid',
        amount: UPLOAD_FEE_ZMW,
        currency: 'ZMW',
        paymentReference: existingPaid.paymentReference,
        providerTransactionId: existingPaid.providerTransactionId,
        method: existingPaid.paymentMethod,
        uploadAuthToken: existingPaid.uploadAuthProof,
        message: 'Your K12 payment for this upload is already verified. Continuing upload without charging again.',
      });
      return;
    }

    if (!apiKey || !apiSecret) {
      res.status(503).json({
        configured: false,
        error:
          'Lipila.io live credentials (LIPILA_API_KEY and LIPILA_API_SECRET) are not configured on the server. Mobile Money checkout cannot start until credentials are added in Secrets.',
      });
      return;
    }

    const paymentReference = `ZED-${uploadType.toUpperCase()}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const callbackUrl = appUrl ? `${appUrl}/api/payments/lipila/webhook` : undefined;
    const nowIso = new Date().toISOString();

    try {
      const response = await fetch(`${baseUrl}/collections/mobile-money`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'x-api-secret': apiSecret,
        },
        body: JSON.stringify({
          currency: 'ZMW',
          amount: UPLOAD_FEE_ZMW,
          accountNumber: normalizedPhone,
          paymentType: mapMethodToLipilaType(method),
          referenceId: paymentReference,
          ...(callbackUrl ? { callbackUrl } : {}),
          ...(process.env.LIPILA_MERCHANT_ID ? { merchantId: process.env.LIPILA_MERCHANT_ID } : {}),
          narration:
            typeof narration === 'string' && narration.trim()
              ? narration.trim().slice(0, 120)
              : `Zedvevo ${uploadType === 'song' ? 'Song' : 'Video'} Upload Fee (K12)`,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
      const gatewayMsg = String(inner?.message || data?.message || '');
      const providerTxId = String(inner?.transactionId || inner?.externalId || inner?.id || '');
      const merchantAccount = String(
        inner?.merchantAccount || inner?.tillNumber || inner?.merchantCode || process.env.LIPILA_MERCHANT_ID || ''
      );
      const merchantInstructions = String(
        inner?.instructions || inner?.ussdPrompt || inner?.message || 'Approve the Mobile Money prompt on your handset.'
      );

      if (!response.ok) {
        const classifiedFailure = classifyLipilaGatewayStatus('failed', gatewayMsg);
        const finalStatus: LipilaPaymentStatus =
          classifiedFailure === 'insufficient_funds' ||
          classifiedFailure === 'declined' ||
          classifiedFailure === 'cancelled' ||
          classifiedFailure === 'timeout'
            ? classifiedFailure
            : 'failed';

        const txRecord: LipilaLedgerTransaction = {
          id: paymentReference,
          paymentReference,
          providerTransactionId: providerTxId || undefined,
          userId: req.uid || '',
          userEmail: req.userEmail || '',
          uploadId: uploadId.trim(),
          uploadType,
          amount: UPLOAD_FEE_ZMW,
          currency: 'ZMW',
          paymentMethod: method,
          phoneNumber: normalizedPhone,
          status: finalStatus,
          statusMessage: gatewayMsg || 'Lipila.io rejected the payment request.',
          gatewayResponse: data,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        ledger.transactions[paymentReference] = txRecord;
        writeLedger(ledger);

        res.status(response.status === 402 ? 402 : response.status).json({
          configured: true,
          status: finalStatus,
          paymentReference,
          amount: UPLOAD_FEE_ZMW,
          currency: 'ZMW',
          method,
          error: gatewayMsg || 'Lipila.io gateway rejected the payment request.',
          gatewayResponse: data,
        });
        return;
      }

      const initialStatus = classifyLipilaGatewayStatus(inner?.status || data?.status || 'pending', gatewayMsg);
      const txRecord: LipilaLedgerTransaction = {
        id: paymentReference,
        paymentReference,
        providerTransactionId: providerTxId || undefined,
        userId: req.uid || '',
        userEmail: req.userEmail || '',
        uploadId: uploadId.trim(),
        uploadType,
        amount: UPLOAD_FEE_ZMW,
        currency: 'ZMW',
        paymentMethod: method,
        phoneNumber: normalizedPhone,
        status: initialStatus === 'paid' ? 'pending' : initialStatus, // Must still verify via Lipila status check
        statusMessage: merchantInstructions,
        merchantAccount: merchantAccount || undefined,
        merchantInstructions,
        gatewayResponse: data,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      ledger.transactions[paymentReference] = txRecord;
      writeLedger(ledger);

      res.json({
        configured: true,
        status: txRecord.status,
        paymentReference,
        providerTransactionId: providerTxId || undefined,
        amount: UPLOAD_FEE_ZMW,
        currency: 'ZMW',
        method,
        phoneNumber: normalizedPhone,
        merchantAccount: merchantAccount || undefined,
        merchantInstructions,
        gatewayResponse: data,
      });
    } catch {
      res.status(502).json({ error: 'Unable to reach Lipila.io gateway at this time. Please retry shortly.' });
    }
  });

  // Verify / Poll Live Lipila Transaction Status
  app.get('/api/payments/lipila/status/:referenceId', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const referenceId = String(req.params.referenceId || '').trim();
    if (!referenceId) {
      res.status(400).json({ error: 'Payment reference is required.' });
      return;
    }

    const ledger = readLedger();
    const tx = ledger.transactions[referenceId];
    if (!tx) {
      res.status(404).json({ error: 'Invalid payment reference.' });
      return;
    }
    if (tx.userId !== req.uid && !isAdminEmail(req.userEmail)) {
      res.status(403).json({ error: 'You are not authorized to access this payment record.' });
      return;
    }

    if (tx.status === 'paid' && tx.uploadAuthProof && tx.verifiedAt) {
      res.json({
        status: 'paid',
        verified: true,
        paymentReference: tx.paymentReference,
        providerTransactionId: tx.providerTransactionId,
        amount: tx.amount,
        currency: tx.currency,
        method: tx.paymentMethod,
        verifiedAt: tx.verifiedAt,
        uploadAuthToken: tx.uploadAuthProof,
        message: 'K12 Mobile Money payment verified.',
      });
      return;
    }

    const apiKey = process.env.LIPILA_API_KEY;
    const apiSecret = process.env.LIPILA_API_SECRET;
    if (!apiKey || !apiSecret) {
      res.status(503).json({ error: 'Lipila.io live credentials are not configured on the server.' });
      return;
    }

    const gw = await queryLipilaGatewayTransaction(referenceId);
    const nowIso = new Date().toISOString();

    if (!gw.ok) {
      res.json({
        status: tx.status,
        verified: false,
        paymentReference: tx.paymentReference,
        amount: tx.amount,
        currency: tx.currency,
        method: tx.paymentMethod,
        message: gw.message || 'Waiting for Mobile Money confirmation from Lipila.',
      });
      return;
    }

    if (gw.status === 'paid') {
      if (gw.currency !== 'ZMW' || gw.amount < UPLOAD_FEE_ZMW || !gw.providerTransactionId) {
        tx.status = 'failed';
        tx.statusMessage = 'Gateway amount, currency (ZMW), or transaction reference did not match K12 verification requirements.';
        tx.gatewayResponse = gw.raw;
        tx.updatedAt = nowIso;
        writeLedger(ledger);
        res.status(400).json({
          status: 'failed',
          verified: false,
          paymentReference: tx.paymentReference,
          error: tx.statusMessage,
        });
        return;
      }

      const proofToken = mintUploadAuthToken({
        paymentReference: tx.paymentReference,
        uploadId: tx.uploadId,
        uploadType: tx.uploadType,
        userId: tx.userId,
        providerTransactionId: gw.providerTransactionId,
        amount: UPLOAD_FEE_ZMW,
        currency: 'ZMW',
        verifiedAt: nowIso,
      });

      tx.status = 'paid';
      tx.providerTransactionId = gw.providerTransactionId;
      tx.verifiedAt = nowIso;
      tx.updatedAt = nowIso;
      tx.statusMessage = 'Payment confirmed by Lipila.';
      tx.uploadAuthProof = proofToken;
      tx.gatewayResponse = gw.raw;
      writeLedger(ledger);

      res.json({
        status: 'paid',
        verified: true,
        paymentReference: tx.paymentReference,
        providerTransactionId: tx.providerTransactionId,
        amount: tx.amount,
        currency: tx.currency,
        method: tx.paymentMethod,
        verifiedAt: tx.verifiedAt,
        uploadAuthToken: proofToken,
        message: 'Payment confirmed! Proceeding to finalize your upload.',
      });
      return;
    }

    tx.status = gw.status;
    tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
    tx.statusMessage = gw.message;
    tx.gatewayResponse = gw.raw;
    tx.updatedAt = nowIso;
    writeLedger(ledger);

    res.json({
      status: tx.status,
      verified: false,
      paymentReference: tx.paymentReference,
      providerTransactionId: tx.providerTransactionId,
      amount: tx.amount,
      currency: tx.currency,
      method: tx.paymentMethod,
      message: gw.message,
    });
  });

  // Mark Direct Video Upload Payment Proof Consumed After Upload Finalized
  app.post('/api/payments/lipila/consume-video-proof', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const { uploadAuthToken } = req.body || {};
    const check = verifyUploadAuthToken(uploadAuthToken, req.uid || '', 'video');
    if (!check.ok || !check.payload) {
      res.status(402).json({ error: check.error || 'Verified K12 payment receipt required.' });
      return;
    }
    const ledger = readLedger();
    const tx = ledger.transactions[check.payload.paymentReference];
    if (tx) {
      tx.consumedByMedia = true;
      tx.mediaProcessingFailed = false;
      tx.updatedAt = new Date().toISOString();
      writeLedger(ledger);
    }
    res.json({ ok: true, paymentReference: check.payload.paymentReference });
  });

  // Lipila.io Server Webhook Handler (Idempotent + Re-verifies via Lipila Status API)
  app.post('/api/payments/lipila/webhook', async (req: Request, res: Response) => {
    const webhookSecret = process.env.LIPILA_WEBHOOK_SECRET;
    if (webhookSecret) {
      const provided =
        String(req.headers['x-webhook-secret'] || req.headers['x-lipila-signature'] || '').trim();
      const bufA = Buffer.from(provided, 'utf8');
      const bufB = Buffer.from(webhookSecret.trim(), 'utf8');
      if (!provided || bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
        res.status(401).json({ error: 'Invalid webhook signature.' });
        return;
      }
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const payload = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : body;
    const referenceId = String(payload.referenceId || payload.reference || body.referenceId || '').trim();
    const providerTxId = String(payload.transactionId || payload.externalId || payload.id || '').trim();
    const rawStatus = String(payload.status || payload.transactionStatus || body.status || '');
    const eventType = String(body.event || body.eventType || 'payment.update');

    const ledger = readLedger();
    const dedupeKey = `${referenceId}:${providerTxId}:${rawStatus}:${eventType}`;
    const alreadyLogged = ledger.webhooks.some((w) => w.dedupeKey === dedupeKey);

    if (!alreadyLogged) {
      ledger.webhooks.unshift({
        id: crypto.randomUUID(),
        dedupeKey,
        paymentReference: referenceId,
        providerTransactionId: providerTxId || undefined,
        eventType,
        status: rawStatus || 'unknown',
        verified: Boolean(referenceId && ledger.transactions[referenceId]),
        payload: body,
        receivedAt: new Date().toISOString(),
      });
      if (ledger.webhooks.length > 500) {
        ledger.webhooks = ledger.webhooks.slice(0, 500);
      }
    }

    if (referenceId && ledger.transactions[referenceId]) {
      const tx = ledger.transactions[referenceId];
      if (tx.status !== 'paid') {
        const apiKey = process.env.LIPILA_API_KEY;
        const apiSecret = process.env.LIPILA_API_SECRET;
        if (apiKey && apiSecret) {
          const gw = await queryLipilaGatewayTransaction(referenceId);
          const nowIso = new Date().toISOString();
          if (gw.ok && gw.status === 'paid' && gw.currency === 'ZMW' && gw.amount >= UPLOAD_FEE_ZMW && gw.providerTransactionId) {
            tx.status = 'paid';
            tx.providerTransactionId = gw.providerTransactionId;
            tx.verifiedAt = nowIso;
            tx.updatedAt = nowIso;
            tx.statusMessage = 'Confirmed via webhook & Lipila status check.';
            tx.uploadAuthProof = mintUploadAuthToken({
              paymentReference: tx.paymentReference,
              uploadId: tx.uploadId,
              uploadType: tx.uploadType,
              userId: tx.userId,
              providerTransactionId: gw.providerTransactionId,
              amount: UPLOAD_FEE_ZMW,
              currency: 'ZMW',
              verifiedAt: nowIso,
            });
            tx.gatewayResponse = gw.raw;
          } else if (gw.ok) {
            tx.status = gw.status;
            tx.statusMessage = gw.message;
            tx.updatedAt = nowIso;
            tx.gatewayResponse = gw.raw;
          }
        }
      }
    }

    writeLedger(ledger);
    res.json({ received: true });
  });

  // Admin-Only Lipila Ledger & Webhook Reconciliation
  app.get('/api/payments/lipila/ledger', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!isAdminEmail(req.userEmail)) {
      res.status(403).json({ error: 'Only verified administrators can inspect payment ledger data.' });
      return;
    }
    const ledger = readLedger();
    const transactions = Object.values(ledger.transactions).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
    res.json({
      transactions,
      webhooks: ledger.webhooks,
    });
  });

  app.post('/api/payments/lipila/reconcile/:referenceId', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isAdminEmail(req.userEmail)) {
      res.status(403).json({ error: 'Only verified administrators can reconcile Lipila payments.' });
      return;
    }
    const referenceId = String(req.params.referenceId || '').trim();
    const ledger = readLedger();
    const tx = ledger.transactions[referenceId];
    if (!tx) {
      res.status(404).json({ error: 'Transaction reference not found in server ledger.' });
      return;
    }
    if (!process.env.LIPILA_API_KEY || !process.env.LIPILA_API_SECRET) {
      res.status(503).json({ error: 'Lipila.io server credentials are required to reconcile with the gateway.' });
      return;
    }
    const gw = await queryLipilaGatewayTransaction(referenceId);
    const nowIso = new Date().toISOString();
    if (!gw.ok) {
      res.status(502).json({ error: gw.message || 'Lipila gateway query failed.' });
      return;
    }
    tx.status = gw.status;
    tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
    tx.statusMessage = gw.message;
    tx.gatewayResponse = gw.raw;
    tx.updatedAt = nowIso;
    if (gw.status === 'paid' && gw.currency === 'ZMW' && gw.amount >= UPLOAD_FEE_ZMW && gw.providerTransactionId) {
      tx.verifiedAt = tx.verifiedAt || nowIso;
      tx.uploadAuthProof =
        tx.uploadAuthProof ||
        mintUploadAuthToken({
          paymentReference: tx.paymentReference,
          uploadId: tx.uploadId,
          uploadType: tx.uploadType,
          userId: tx.userId,
          providerTransactionId: gw.providerTransactionId,
          amount: UPLOAD_FEE_ZMW,
          currency: 'ZMW',
          verifiedAt: tx.verifiedAt,
        });
    }
    writeLedger(ledger);
    res.json({ transaction: tx });
  });

  // Helper: format ISO-8601 YouTube duration (e.g. PT4M12S -> 4:12)
  function formatIsoDuration(iso?: string): string {
    if (!iso) return '';
    const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return '';
    const hours = Number(match[1] || 0);
    const mins = Number(match[2] || 0);
    const secs = Number(match[3] || 0);
    if (hours > 0) {
      return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  function extractYouTubeId(input: string): string | null {
    const trimmed = input.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.includes('youtu.be')) {
        const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
        return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
      }
      if (parsed.hostname.includes('youtube.com')) {
        const vParam = parsed.searchParams.get('v');
        if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
        const parts = parsed.pathname.split('/').filter(Boolean);
        if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
          return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function parseViewCountText(text?: string): number {
    if (!text) return 0;
    const clean = text.replace(/views?/gi, '').trim().toUpperCase();
    const numeric = parseFloat(clean.replace(/,/g, ''));
    if (!Number.isFinite(numeric)) return 0;
    if (clean.includes('B')) return Math.round(numeric * 1_000_000_000);
    if (clean.includes('M')) return Math.round(numeric * 1_000_000);
    if (clean.includes('K')) return Math.round(numeric * 1_000);
    return Math.round(numeric);
  }

  function extractYtInitialData(html: string): Record<string, unknown> | null {
    const marker = 'var ytInitialData = ';
    const startMarkerIdx = html.indexOf(marker);
    if (startMarkerIdx === -1) return null;
    const jsonStart = html.indexOf('{', startMarkerIdx + marker.length);
    if (jsonStart === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = jsonStart; i < html.length; i++) {
      const ch = html[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(jsonStart, i + 1)) as Record<string, unknown>;
            } catch {
              return null;
            }
          }
        }
      }
    }
    return null;
  }

  interface DiscoveredYouTubeVideo {
    youtubeId: string;
    title: string;
    description: string;
    thumbnailUrl: string;
    channelTitle: string;
    publishedAt: string;
    duration: string;
    viewCount: number;
    likeCount: number;
    privacyStatus: string;
  }

  function collectVideoRenderers(node: unknown, out: DiscoveredYouTubeVideo[], seen: Set<string>) {
    if (!node || typeof node !== 'object' || out.length >= 24) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        collectVideoRenderers(item, out, seen);
        if (out.length >= 24) break;
      }
      return;
    }

    const record = node as Record<string, unknown>;
    if (record.videoRenderer && typeof record.videoRenderer === 'object') {
      const vr = record.videoRenderer as {
        videoId?: string;
        title?: { runs?: Array<{ text?: string }>; simpleText?: string };
        descriptionSnippet?: { runs?: Array<{ text?: string }> };
        detailedMetadataSnippets?: Array<{ snippetText?: { runs?: Array<{ text?: string }> } }>;
        thumbnail?: { thumbnails?: Array<{ url?: string }> };
        ownerText?: { runs?: Array<{ text?: string }> };
        longBylineText?: { runs?: Array<{ text?: string }> };
        publishedTimeText?: { simpleText?: string };
        lengthText?: { simpleText?: string };
        viewCountText?: { simpleText?: string };
      };
      const id = vr.videoId;
      if (typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id) && !seen.has(id)) {
        seen.add(id);
        const title =
          vr.title?.runs?.map((r) => r.text || '').join('').trim() ||
          vr.title?.simpleText?.trim() ||
          '';
        const description =
          vr.detailedMetadataSnippets?.[0]?.snippetText?.runs?.map((r) => r.text || '').join('') ||
          vr.descriptionSnippet?.runs?.map((r) => r.text || '').join('') ||
          '';
        const thumbs = Array.isArray(vr.thumbnail?.thumbnails) ? vr.thumbnail.thumbnails : [];
        const rawThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
        const thumbnailUrl = rawThumb.startsWith('//') ? `https:${rawThumb}` : rawThumb;
        const channelTitle =
          vr.ownerText?.runs?.[0]?.text ||
          vr.longBylineText?.runs?.[0]?.text ||
          'YouTube';

        if (title) {
          out.push({
            youtubeId: id,
            title,
            description,
            thumbnailUrl,
            channelTitle,
            publishedAt: vr.publishedTimeText?.simpleText || '',
            duration: vr.lengthText?.simpleText || '',
            viewCount: parseViewCountText(vr.viewCountText?.simpleText),
            likeCount: 0,
            privacyStatus: 'public',
          });
        }
      }
      return;
    }

    for (const val of Object.values(record)) {
      if (val && typeof val === 'object') {
        collectVideoRenderers(val, out, seen);
        if (out.length >= 24) break;
      }
    }
  }

  const ytDiscoverCache = new Map<string, { expiresAt: number; videos: DiscoveredYouTubeVideo[] }>();

  // Public Live YouTube Video Discovery (Real Zambian & Music Videos from YouTube)
  app.get('/api/youtube/discover', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const searchQuery = (rawQ || 'Zambian music video official').slice(0, 100);
    const cacheKey = searchQuery.toLowerCase();
    const cached = ytDiscoverCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.videos.length > 0) {
      res.json({ query: searchQuery, source: 'cache', videos: cached.videos });
      return;
    }

    const ytToken =
      typeof req.headers['x-youtube-access-token'] === 'string' ? req.headers['x-youtube-access-token'].trim() : '';
    const apiKey = process.env.YOUTUBE_API_KEY || '';

    try {
      // 1. Prefer official YouTube Data API v3 when API key or OAuth token is present
      if (apiKey || ytToken) {
        const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
        searchUrl.searchParams.set('part', 'snippet');
        searchUrl.searchParams.set('type', 'video');
        searchUrl.searchParams.set('videoEmbeddable', 'true');
        searchUrl.searchParams.set('maxResults', '24');
        searchUrl.searchParams.set('q', searchQuery);
        if (!ytToken && apiKey) {
          searchUrl.searchParams.set('key', apiKey);
        }

        const searchRes = await fetch(searchUrl.toString(), {
          headers: ytToken ? { Authorization: `Bearer ${ytToken}` } : {},
        });
        if (searchRes.ok) {
          const searchData = await searchRes.json();
          const ids = (Array.isArray(searchData?.items) ? searchData.items : [])
            .map((it: { id?: { videoId?: string } }) => it.id?.videoId)
            .filter((id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id));

          if (ids.length > 0) {
            const vidsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
            vidsUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
            vidsUrl.searchParams.set('id', ids.join(','));
            if (!ytToken && apiKey) {
              vidsUrl.searchParams.set('key', apiKey);
            }
            const vidsRes = await fetch(vidsUrl.toString(), {
              headers: ytToken ? { Authorization: `Bearer ${ytToken}` } : {},
            });
            if (vidsRes.ok) {
              const vidsData = await vidsRes.json();
              const formatted: DiscoveredYouTubeVideo[] = (Array.isArray(vidsData?.items) ? vidsData.items : []).map(
                (v: {
                  id: string;
                  snippet?: {
                    title?: string;
                    description?: string;
                    channelTitle?: string;
                    publishedAt?: string;
                    thumbnails?: Record<string, { url?: string }>;
                  };
                  contentDetails?: { duration?: string };
                  statistics?: { viewCount?: string; likeCount?: string };
                }) => ({
                  youtubeId: v.id,
                  title: v.snippet?.title || 'YouTube Video',
                  description: v.snippet?.description || '',
                  thumbnailUrl:
                    v.snippet?.thumbnails?.maxres?.url ||
                    v.snippet?.thumbnails?.high?.url ||
                    v.snippet?.thumbnails?.medium?.url ||
                    `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
                  channelTitle: v.snippet?.channelTitle || 'YouTube',
                  publishedAt: (v.snippet?.publishedAt || '').split('T')[0],
                  duration: formatIsoDuration(v.contentDetails?.duration),
                  viewCount: Number(v.statistics?.viewCount || 0),
                  likeCount: Number(v.statistics?.likeCount || 0),
                  privacyStatus: 'public',
                })
              );

              if (formatted.length > 0) {
                if (ytDiscoverCache.size >= 50) {
                  const firstKey = ytDiscoverCache.keys().next().value;
                  if (firstKey) ytDiscoverCache.delete(firstKey);
                }
                ytDiscoverCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, videos: formatted });
                res.json({ query: searchQuery, source: 'youtube_api_v3', videos: formatted });
                return;
              }
            }
          }
        }
      }

      // 2. Live public YouTube search results page parsing (real YouTube catalog, zero fake items)
      const ytPageRes = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}&hl=en`,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        }
      );

      if (!ytPageRes.ok) {
        res.status(502).json({ error: 'Unable to fetch live videos from YouTube right now.', videos: [] });
        return;
      }

      const html = await ytPageRes.text();
      const initialData = extractYtInitialData(html);
      const discovered: DiscoveredYouTubeVideo[] = [];
      if (initialData) {
        collectVideoRenderers(initialData, discovered, new Set<string>());
      }

      if (discovered.length > 0) {
        if (ytDiscoverCache.size >= 50) {
          const firstKey = ytDiscoverCache.keys().next().value;
          if (firstKey) ytDiscoverCache.delete(firstKey);
        }
        ytDiscoverCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, videos: discovered });
      }

      res.json({ query: searchQuery, source: 'youtube_live', videos: discovered });
    } catch {
      res.status(502).json({ error: 'Unable to connect to YouTube to discover videos.', videos: [] });
    }
  });

  // Official @ZedvevoVideos Channel Connection Status (Never exposes admin email or private details publicly)
  app.get('/api/youtube/official/status', async (req: AuthenticatedRequest, res: Response) => {
    await extractOptionalAuth(req);
    const token = await refreshOfficialTokenIfNeeded();
    const isAdminCaller = isAdminEmail(req.userEmail);
    res.json({
      connected: Boolean(token && officialYouTubeSession?.channelId),
      channelVerified: Boolean(officialYouTubeSession?.channelId),
      channelId: isAdminCaller ? officialYouTubeSession?.channelId || '' : '',
      channelHandle: isAdminCaller ? `@${OFFICIAL_YT_HANDLE_BARE}` : '',
      channelTitle: officialYouTubeSession?.channelTitle || 'Zedvevo Videos',
      avatarUrl: officialYouTubeSession?.avatarUrl || '',
      subscriberCount: officialYouTubeSession?.subscriberCount || 0,
      videoCount: officialYouTubeSession?.videoCount || 0,
      verifiedAt: isAdminCaller ? officialYouTubeSession?.verifiedAt || '' : '',
      connectedByEmail: isAdminCaller ? officialYouTubeSession?.connectedByEmail || '' : '',
    });
  });

  // Admin-Only Authorization of Official @ZedvevoVideos Channel
  app.post('/api/youtube/official/authorize', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isAdminEmail(req.userEmail)) {
      res.status(403).json({ error: 'Only verified administrators can connect the official @ZedvevoVideos channel.' });
      return;
    }
    const ytToken = typeof req.headers['x-youtube-access-token'] === 'string' ? req.headers['x-youtube-access-token'].trim() : '';
    if (!ytToken) {
      res.status(400).json({ error: 'Google OAuth YouTube access token is required.' });
      return;
    }
    try {
      const result = await verifyAccountOwnsOfficialChannel(ytToken, req.userEmail || 'admin');
      if (!result.ok || !result.session) {
        res.status(result.status || 403).json({ error: result.error || 'Channel ownership verification failed.' });
        return;
      }
      officialYouTubeSession = result.session;
      res.json({
        connected: true,
        channelVerified: true,
        channelId: result.session.channelId,
        channelHandle: result.session.channelHandle,
        channelTitle: result.session.channelTitle,
        avatarUrl: result.session.avatarUrl,
        subscriberCount: result.session.subscriberCount,
        videoCount: result.session.videoCount,
        verifiedAt: result.session.verifiedAt,
        connectedByEmail: result.session.connectedByEmail,
      });
    } catch {
      res.status(502).json({ error: 'Failed to verify official YouTube channel credentials.' });
    }
  });

  app.post('/api/youtube/official/disconnect', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!isAdminEmail(req.userEmail)) {
      res.status(403).json({ error: 'Only verified administrators can disconnect the official YouTube channel.' });
      return;
    }
    officialYouTubeSession = null;
    res.json({ connected: false, channelVerified: false });
  });

  // Fetch Real Videos Specifically from Official https://www.youtube.com/@ZedvevoVideos Channel
  const officialVideosCache: { expiresAt: number; videos: DiscoveredYouTubeVideo[] } = {
    expiresAt: 0,
    videos: [],
  };

  app.get('/api/youtube/official/videos', async (_req: Request, res: Response) => {
    if (officialVideosCache.expiresAt > Date.now() && officialVideosCache.videos.length > 0) {
      res.json({
        channelHandle: `@${OFFICIAL_YT_HANDLE_BARE}`,
        source: 'cache',
        videos: officialVideosCache.videos,
      });
      return;
    }

    const token = await refreshOfficialTokenIfNeeded();
    const apiKey = process.env.YOUTUBE_API_KEY || '';
    const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

    try {
      let uploadsPlaylistId = officialYouTubeSession?.uploadsPlaylistId || '';
      let channelTitle = officialYouTubeSession?.channelTitle || 'Zedvevo Videos';

      if ((token || apiKey) && !uploadsPlaylistId) {
        const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        chUrl.searchParams.set('part', 'snippet,contentDetails');
        chUrl.searchParams.set('forHandle', OFFICIAL_YT_HANDLE_BARE);
        if (!token && apiKey) chUrl.searchParams.set('key', apiKey);
        const chRes = await fetch(chUrl.toString(), { headers: authHeaders });
        if (chRes.ok) {
          const chData = await chRes.json();
          const channel = Array.isArray(chData?.items) ? chData.items[0] : null;
          if (channel) {
            uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads || '';
            channelTitle = channel.snippet?.title || channelTitle;
          }
        }
      }

      if ((token || apiKey) && uploadsPlaylistId) {
        const playlistUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
        playlistUrl.searchParams.set('part', 'snippet,contentDetails');
        playlistUrl.searchParams.set('playlistId', uploadsPlaylistId);
        playlistUrl.searchParams.set('maxResults', '30');
        if (!token && apiKey) playlistUrl.searchParams.set('key', apiKey);

        const plRes = await fetch(playlistUrl.toString(), { headers: authHeaders });
        if (plRes.ok) {
          const plData = await plRes.json();
          const videoIds = (Array.isArray(plData?.items) ? plData.items : [])
            .map((it: { contentDetails?: { videoId?: string } }) => it.contentDetails?.videoId)
            .filter((id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id));

          if (videoIds.length > 0) {
            const vidsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
            vidsUrl.searchParams.set('part', 'snippet,contentDetails,statistics,status');
            vidsUrl.searchParams.set('id', videoIds.join(','));
            if (!token && apiKey) vidsUrl.searchParams.set('key', apiKey);

            const vidsRes = await fetch(vidsUrl.toString(), { headers: authHeaders });
            if (vidsRes.ok) {
              const vidsData = await vidsRes.json();
              const formatted: DiscoveredYouTubeVideo[] = (Array.isArray(vidsData?.items) ? vidsData.items : []).map(
                (v: {
                  id: string;
                  snippet?: {
                    title?: string;
                    description?: string;
                    channelTitle?: string;
                    publishedAt?: string;
                    thumbnails?: Record<string, { url?: string }>;
                  };
                  contentDetails?: { duration?: string };
                  statistics?: { viewCount?: string; likeCount?: string };
                  status?: { privacyStatus?: string };
                }) => ({
                  youtubeId: v.id,
                  title: v.snippet?.title || 'Zedvevo Video',
                  description: v.snippet?.description || '',
                  thumbnailUrl:
                    v.snippet?.thumbnails?.maxres?.url ||
                    v.snippet?.thumbnails?.high?.url ||
                    v.snippet?.thumbnails?.medium?.url ||
                    v.snippet?.thumbnails?.default?.url ||
                    `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
                  channelTitle: v.snippet?.channelTitle || channelTitle,
                  publishedAt: (v.snippet?.publishedAt || '').split('T')[0],
                  duration: formatIsoDuration(v.contentDetails?.duration),
                  viewCount: Number(v.statistics?.viewCount || 0),
                  likeCount: Number(v.statistics?.likeCount || 0),
                  privacyStatus: v.status?.privacyStatus || 'public',
                })
              );

              officialVideosCache.expiresAt = Date.now() + 3 * 60 * 1000;
              officialVideosCache.videos = formatted;
              res.json({
                channelHandle: `@${OFFICIAL_YT_HANDLE_BARE}`,
                source: 'youtube_api_v3',
                videos: formatted,
              });
              return;
            }
          }
        }
      }

      // Live channel page fallback for public @ZedvevoVideos videos
      const chPageRes = await fetch(`https://www.youtube.com/@${OFFICIAL_YT_HANDLE_BARE}/videos?hl=en`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (chPageRes.ok) {
        const html = await chPageRes.text();
        const initialData = extractYtInitialData(html);
        const discovered: DiscoveredYouTubeVideo[] = [];
        if (initialData) {
          collectVideoRenderers(initialData, discovered, new Set<string>());
        }
        officialVideosCache.expiresAt = Date.now() + 3 * 60 * 1000;
        officialVideosCache.videos = discovered;
        res.json({
          channelHandle: `@${OFFICIAL_YT_HANDLE_BARE}`,
          source: 'official_channel_live',
          videos: discovered,
        });
        return;
      }

      res.json({ channelHandle: `@${OFFICIAL_YT_HANDLE_BARE}`, source: 'unavailable', videos: [] });
    } catch {
      res.status(502).json({ error: 'Failed to retrieve videos from official Zedvevo Videos channel.', videos: [] });
    }
  });

  // Lookup Real Metadata for Any YouTube Video URL or ID (Admin Tool)
  app.post('/api/youtube/lookup', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const rawInput = typeof req.body?.input === 'string' ? req.body.input : '';
    const videoId = extractYouTubeId(rawInput);
    if (!videoId) {
      res.status(400).json({ error: 'Please enter a valid Video URL or 11-character Video ID.' });
      return;
    }

    const officialToken = await refreshOfficialTokenIfNeeded();
    const apiKey = process.env.YOUTUBE_API_KEY || '';

    try {
      if (officialToken || apiKey) {
        const lookupUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
        lookupUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
        lookupUrl.searchParams.set('id', videoId);
        if (!officialToken && apiKey) {
          lookupUrl.searchParams.set('key', apiKey);
        }
        const apiRes = await fetch(lookupUrl.toString(), {
          headers: officialToken ? { Authorization: `Bearer ${officialToken}` } : {},
        });
        const apiData = await apiRes.json();
        const item = Array.isArray(apiData?.items) ? apiData.items[0] : null;
        if (apiRes.ok && item) {
          res.json({
            youtubeId: item.id,
            title: item.snippet?.title || '',
            description: item.snippet?.description || '',
            channelTitle: item.snippet?.channelTitle || '',
            thumbnailUrl:
              item.snippet?.thumbnails?.maxres?.url ||
              item.snippet?.thumbnails?.high?.url ||
              item.snippet?.thumbnails?.medium?.url ||
              `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            duration: formatIsoDuration(item.contentDetails?.duration),
            viewCount: Number(item.statistics?.viewCount || 0),
          });
          return;
        }
      }

      const oembedUrl = new URL('https://www.youtube.com/oembed');
      oembedUrl.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
      oembedUrl.searchParams.set('format', 'json');
      const oembedRes = await fetch(oembedUrl.toString());
      if (!oembedRes.ok) {
        res.status(404).json({ error: 'Could not find a public video with that ID.' });
        return;
      }
      const oembed = await oembedRes.json();
      res.json({
        youtubeId: videoId,
        title: oembed.title || '',
        description: '',
        channelTitle: oembed.author_name || '',
        thumbnailUrl: oembed.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        duration: '',
        viewCount: 0,
      });
    } catch {
      res.status(502).json({ error: 'Failed to look up video metadata.' });
    }
  });

  // Centralized Video Publishing Pipeline to Official @ZedvevoVideos Channel
  const centralVideoUpload = multer({
    storage,
    limits: {
      fileSize: 200 * 1024 * 1024, // 200MB max
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      const allowedVideos = ['video/mp4', 'video/quicktime', 'video/webm'];
      if (!allowedVideos.includes(file.mimetype)) {
        cb(new Error(`Unsupported video format (${file.mimetype}). Allowed formats: MP4, MOV, WEBM.`));
        return;
      }
      cb(null, true);
    },
  });

  async function executeResumableUploadToOfficialChannel(params: {
    filePath: string;
    mimeType: string;
    fileSize: number;
    title: string;
    description: string;
    privacyStatus: 'public' | 'unlisted' | 'private';
    ytToken: string;
  }): Promise<{
    ok: boolean;
    status: number;
    error?: string;
    video?: {
      youtubeId: string;
      title: string;
      description: string;
      thumbnailUrl: string;
      privacyStatus: string;
      publishedAt: string;
      channelId: string;
      channelHandle: string;
      channelTitle: string;
    };
  }> {
    const initRes = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.ytToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(params.fileSize),
          'X-Upload-Content-Type': params.mimeType,
        },
        body: JSON.stringify({
          snippet: {
            title: params.title.slice(0, 100),
            description: params.description.slice(0, 4500),
            categoryId: '10',
          },
          status: {
            privacyStatus: params.privacyStatus,
            selfDeclaredMadeForKids: false,
          },
        }),
      }
    );

    if (!initRes.ok) {
      const errBody = await initRes.json().catch(() => ({}));
      return {
        ok: false,
        status: initRes.status,
        error: errBody?.error?.message || 'Official publishing channel rejected the upload session.',
      };
    }

    const uploadLocation = initRes.headers.get('location');
    if (!uploadLocation || !uploadLocation.startsWith('https://')) {
      return {
        ok: false,
        status: 502,
        error: 'YouTube did not return a resumable upload session URL.',
      };
    }

    const fileBuffer = await fs.promises.readFile(params.filePath);
    const putRes = await fetch(uploadLocation, {
      method: 'PUT',
      headers: {
        'Content-Length': String(fileBuffer.length),
        'Content-Type': params.mimeType,
      },
      body: fileBuffer,
    });

    const ytVideo = await putRes.json().catch(() => ({}));
    if (!putRes.ok || !ytVideo?.id) {
      return {
        ok: false,
        status: putRes.status || 502,
        error: ytVideo?.error?.message || 'Transfer to official publishing channel failed.',
      };
    }

    const thumbnailUrl =
      ytVideo.snippet?.thumbnails?.maxres?.url ||
      ytVideo.snippet?.thumbnails?.high?.url ||
      ytVideo.snippet?.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${ytVideo.id}/hqdefault.jpg`;

    officialVideosCache.expiresAt = 0;

    return {
      ok: true,
      status: 200,
      video: {
        youtubeId: ytVideo.id,
        title: ytVideo.snippet?.title || params.title,
        description: ytVideo.snippet?.description || params.description,
        thumbnailUrl,
        privacyStatus: ytVideo.status?.privacyStatus || params.privacyStatus,
        publishedAt: ytVideo.snippet?.publishedAt || new Date().toISOString(),
        channelId: officialYouTubeSession?.channelId || '',
        channelHandle: `@${OFFICIAL_YT_HANDLE_BARE}`,
        channelTitle: officialYouTubeSession?.channelTitle || 'Zedvevo Videos',
      },
    };
  }

  app.post('/api/youtube/central-upload', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    centralVideoUpload.single('file')(req, res, async (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Video file rejected.';
        res.status(400).json({ error: message });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select a video file from your device.' });
        return;
      }

      const resolvedPath = path.resolve(UPLOADS_DIR, req.file.filename);
      if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }

      let preserveForRetry = false;
      let verifiedPaymentRef: string | null = null;
      try {
        const isAdminDirect = req.body?.adminDirect === 'true' && isAdminEmail(req.userEmail);
        if (!isAdminDirect) {
          const proofCheck = verifyUploadAuthToken(req.body?.uploadAuthToken, req.uid || '', 'video');
          if (!proofCheck.ok || !proofCheck.payload) {
            res.status(402).json({
              error: proofCheck.error || 'K12 payment verification is required before publishing a video.',
            });
            return;
          }
          verifiedPaymentRef = proofCheck.payload.paymentReference;
        }

        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
        const rawPrivacy = typeof req.body?.privacyStatus === 'string' ? req.body.privacyStatus : 'public';
        const privacyStatus: 'public' | 'unlisted' | 'private' =
          rawPrivacy === 'unlisted' || rawPrivacy === 'private' ? rawPrivacy : 'public';

        if (!title) {
          res.status(400).json({ error: 'Video title is required for publishing.' });
          return;
        }

        // Compute SHA-256 hash to prevent duplicate video uploads
        const fileBytes = await fs.promises.readFile(resolvedPath);
        const fileHash = crypto.createHash('sha256').update(fileBytes).digest('hex');

        let clientHashes: string[] = [];
        try {
          const parsed = JSON.parse(typeof req.body?.existingHashes === 'string' ? req.body.existingHashes : '[]');
          if (Array.isArray(parsed)) {
            clientHashes = parsed.filter((h): h is string => typeof h === 'string');
          }
        } catch {
          clientHashes = [];
        }

        if (seenUploadFileHashes.has(fileHash) || clientHashes.includes(fileHash)) {
          res.status(409).json({
            error: 'Duplicate video file detected. This video has already been submitted to Zedvevo.',
            fileHash,
          });
          return;
        }

        const ytToken = await refreshOfficialTokenIfNeeded();
        if (!ytToken || !officialYouTubeSession?.channelId) {
          const retryName = `yt_retry_${req.file.filename}`;
          const retryPath = path.resolve(UPLOADS_DIR, retryName);
          await fs.promises.rename(resolvedPath, retryPath);
          preserveForRetry = true;
          if (verifiedPaymentRef) {
            const ledger = readLedger();
            const tx = ledger.transactions[verifiedPaymentRef];
            if (tx) {
              tx.mediaProcessingFailed = true;
              tx.consumedByMedia = false;
              tx.updatedAt = new Date().toISOString();
              writeLedger(ledger);
            }
          }
          res.status(503).json({
            error: `Official ${OFFICIAL_YT_HANDLE} publishing channel is not authorized by an administrator yet. Video queued for admin retry (your K12 payment receipt is preserved).`,
            retryFileUrl: `/uploads/${retryName}`,
            fileHash,
          });
          return;
        }

        const result = await executeResumableUploadToOfficialChannel({
          filePath: resolvedPath,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          title,
          description,
          privacyStatus,
          ytToken,
        });

        if (!result.ok || !result.video) {
          const retryName = `yt_retry_${req.file.filename}`;
          const retryPath = path.resolve(UPLOADS_DIR, retryName);
          await fs.promises.rename(resolvedPath, retryPath);
          preserveForRetry = true;
          if (verifiedPaymentRef) {
            const ledger = readLedger();
            const tx = ledger.transactions[verifiedPaymentRef];
            if (tx) {
              tx.mediaProcessingFailed = true;
              tx.consumedByMedia = false;
              tx.updatedAt = new Date().toISOString();
              writeLedger(ledger);
            }
          }
          res.status(result.status || 502).json({
            error: result.error || 'Central publishing upload failed. Queued for admin retry (no extra payment needed).',
            retryFileUrl: `/uploads/${retryName}`,
            fileHash,
          });
          return;
        }

        seenUploadFileHashes.add(fileHash);
        if (verifiedPaymentRef) {
          const ledger = readLedger();
          const tx = ledger.transactions[verifiedPaymentRef];
          if (tx) {
            tx.consumedByMedia = true;
            tx.mediaProcessingFailed = false;
            tx.updatedAt = new Date().toISOString();
            writeLedger(ledger);
          }
        }
        res.json({
          ...result.video,
          fileHash,
        });
      } catch {
        if (verifiedPaymentRef) {
          const ledger = readLedger();
          const tx = ledger.transactions[verifiedPaymentRef];
          if (tx) {
            tx.mediaProcessingFailed = true;
            tx.consumedByMedia = false;
            tx.updatedAt = new Date().toISOString();
            writeLedger(ledger);
          }
        }
        res.status(502).json({ error: 'Network error during centralized video publishing. Your K12 payment receipt remains valid to retry.' });
      } finally {
        if (!preserveForRetry) {
          fs.promises.unlink(resolvedPath).catch(() => {});
        }
      }
    });
  });

  // Admin-Only Retry of Failed Centralized Video Upload Jobs
  app.post('/api/youtube/central-retry', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isAdminEmail(req.userEmail)) {
      res.status(403).json({ error: 'Only verified administrators can retry failed publishing jobs.' });
      return;
    }

    const { retryFileUrl, title, description, privacyStatus, fileHash } = req.body || {};
    const resolved = resolveUploadUrlPath(retryFileUrl);
    if (!resolved || !path.basename(resolved).startsWith('yt_retry_')) {
      res.status(404).json({ error: 'Queued retry video file was not found on the server.' });
      return;
    }

    const ytToken = await refreshOfficialTokenIfNeeded();
    if (!ytToken || !officialYouTubeSession?.channelId) {
      res.status(503).json({ error: `Connect and verify ${OFFICIAL_YT_HANDLE} in Admin Settings before retrying.` });
      return;
    }

    try {
      const stat = await fs.promises.stat(resolved);
      const ext = path.extname(resolved).toLowerCase();
      const mimeType = ext === '.mov' ? 'video/quicktime' : ext === '.webm' ? 'video/webm' : 'video/mp4';
      const safePrivacy: 'public' | 'unlisted' | 'private' =
        privacyStatus === 'unlisted' || privacyStatus === 'private' ? privacyStatus : 'public';

      const result = await executeResumableUploadToOfficialChannel({
        filePath: resolved,
        mimeType,
        fileSize: stat.size,
        title: typeof title === 'string' && title.trim() ? title.trim() : 'Zedvevo Video',
        description: typeof description === 'string' ? description.trim() : '',
        privacyStatus: safePrivacy,
        ytToken,
      });

      if (!result.ok || !result.video) {
        res.status(result.status || 502).json({ error: result.error || 'Retry failed.' });
        return;
      }

      if (typeof fileHash === 'string' && fileHash) {
        seenUploadFileHashes.add(fileHash);
      }
      fs.promises.unlink(resolved).catch(() => {});
      res.json(result.video);
    } catch {
      res.status(502).json({ error: 'Failed to process queued video retry.' });
    }
  });

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Zedvevo server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
