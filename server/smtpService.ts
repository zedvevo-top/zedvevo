import nodemailer from 'nodemailer';
import { encryptSecret, decryptSecret } from './seoEncryption.ts';
import {
  getServerSupabaseConfig,
  getSupabaseWriteClient,
  readEncryptedServerConfigFromSupabase,
  writeEncryptedServerConfigToSupabase,
} from './supabaseService.ts';

const SMTP_CONFIG_ID = 'smtp';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface StoredSmtpRecord {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  encryptedPass?: string;
  fromEmail: string;
  fromName?: string;
  updatedAt?: string;
  updatedBy?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestError?: string;
}

export interface EffectiveSmtpConfig {
  configured: boolean;
  source: 'supabase' | 'env' | 'none';
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
  hasPassword: boolean;
  updatedAt?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestError?: string;
}

export interface SmtpRemainingStep {
  id: string;
  label: string;
  done: boolean;
  detail: string;
}

export interface PublicSmtpStatus {
  configured: boolean;
  source: 'supabase' | 'env' | 'none';
  host: string;
  port: number;
  secure: boolean;
  userMasked: string;
  userRaw: string;
  fromEmail: string;
  fromName: string;
  hasPassword: boolean;
  updatedAt?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestError?: string;
  supabaseUrl: string;
  supabaseAdminAuthReady: boolean;
  remainingChecklist: SmtpRemainingStep[];
}

function maskUser(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (s.includes('@')) {
    const [local, domain] = s.split('@');
    const head = local.slice(0, 2);
    return `${head}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`;
  }
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 2)}••••${s.slice(-2)}`;
}

function parseBooleanEnv(raw: string | undefined): boolean | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes' || v === 'ssl') return true;
  if (v === 'false' || v === '0' || v === 'no' || v === 'starttls' || v === 'tls') return false;
  return null;
}

function sanitizeHost(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .slice(0, 120);
}

function readEnvSmtp(): Partial<StoredSmtpRecord> & { pass?: string } {
  const host = sanitizeHost(process.env['SMTP_HOST'] || '');
  const portRaw = Number(process.env['SMTP_PORT'] || 587);
  const port = Number.isFinite(portRaw) && portRaw >= 1 && portRaw <= 65535 ? Math.trunc(portRaw) : 587;
  const secureFlag = parseBooleanEnv(process.env['SMTP_SECURE']);
  const secure = secureFlag !== null ? secureFlag : port === 465;
  const user = (process.env['SMTP_USER'] || '').trim().slice(0, 160);
  const pass = (process.env['SMTP_PASS'] || '').trim();
  const fromEmail = (process.env['SMTP_FROM'] || user || '').trim().slice(0, 160);
  return {
    host,
    port,
    secure,
    user,
    pass,
    fromEmail,
    fromName: (process.env['SMTP_FROM_NAME'] || 'Zedvevo').trim().slice(0, 80),
  };
}

async function readStoredSmtpRecord(sbToken?: string): Promise<StoredSmtpRecord | null> {
  try {
    const encrypted = await readEncryptedServerConfigFromSupabase(SMTP_CONFIG_ID, {
      userAccessToken: sbToken,
    });
    if (!encrypted) return null;
    const rawJson = decryptSecret(encrypted);
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as Partial<StoredSmtpRecord>;
    if (!parsed || typeof parsed !== 'object') return null;
    const portNum = Number(parsed.port || 587);
    const port = Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535 ? Math.trunc(portNum) : 587;
    return {
      host: sanitizeHost(String(parsed.host || '')),
      port,
      secure: typeof parsed.secure === 'boolean' ? parsed.secure : port === 465,
      user: String(parsed.user || '').trim().slice(0, 160),
      encryptedPass: typeof parsed.encryptedPass === 'string' ? parsed.encryptedPass : undefined,
      fromEmail: String(parsed.fromEmail || '').trim().slice(0, 160),
      fromName: String(parsed.fromName || 'Zedvevo').trim().slice(0, 80),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
      updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : undefined,
      lastTestedAt: typeof parsed.lastTestedAt === 'string' ? parsed.lastTestedAt : undefined,
      lastTestOk: typeof parsed.lastTestOk === 'boolean' ? parsed.lastTestOk : undefined,
      lastTestError: typeof parsed.lastTestError === 'string' ? parsed.lastTestError : undefined,
    };
  } catch {
    return null;
  }
}

export async function getEffectiveSmtpConfig(sbToken?: string): Promise<EffectiveSmtpConfig> {
  const stored = await readStoredSmtpRecord(sbToken);
  const env = readEnvSmtp();

  if (stored && stored.host) {
    const pass = (stored.encryptedPass ? decryptSecret(stored.encryptedPass) : null) || env.pass || '';
    const user = stored.user || env.user || '';
    const fromEmail = stored.fromEmail || env.fromEmail || user;
    const configured = Boolean(stored.host && user && pass && EMAIL_RE.test(fromEmail));
    return {
      configured,
      source: 'supabase',
      host: stored.host,
      port: stored.port,
      secure: stored.secure,
      user,
      pass,
      fromEmail,
      fromName: stored.fromName || 'Zedvevo',
      hasPassword: Boolean(pass),
      updatedAt: stored.updatedAt,
      lastTestedAt: stored.lastTestedAt,
      lastTestOk: stored.lastTestOk,
      lastTestError: stored.lastTestError,
    };
  }

  if (env.host) {
    const configured = Boolean(env.host && env.user && env.pass && EMAIL_RE.test(env.fromEmail || ''));
    return {
      configured,
      source: 'env',
      host: env.host,
      port: env.port || 587,
      secure: Boolean(env.secure),
      user: env.user || '',
      pass: env.pass || '',
      fromEmail: env.fromEmail || '',
      fromName: env.fromName || 'Zedvevo',
      hasPassword: Boolean(env.pass),
    };
  }

  return {
    configured: false,
    source: 'none',
    host: '',
    port: 587,
    secure: false,
    user: '',
    pass: '',
    fromEmail: '',
    fromName: 'Zedvevo',
    hasPassword: false,
  };
}

export function buildSmtpRemainingChecklist(cfg: EffectiveSmtpConfig): {
  supabaseUrl: string;
  supabaseAdminAuthReady: boolean;
  remainingChecklist: SmtpRemainingStep[];
} {
  const sbCfg = getServerSupabaseConfig();
  const supabaseAdminAuthReady = Boolean(getSupabaseWriteClient());

  const remainingChecklist: SmtpRemainingStep[] = [
    {
      id: 'smtp_host_port',
      label: 'SMTP Host & Port (587 STARTTLS or 465 SSL)',
      done: Boolean(cfg.host && cfg.port >= 1 && cfg.port <= 65535),
      detail: cfg.host
        ? `${cfg.host}:${cfg.port} (${cfg.secure ? 'SSL/TLS' : 'STARTTLS'})`
        : 'Enter your mail server host (e.g. smtp.gmail.com, smtp.resend.com, smtp.zoho.com) and port.',
    },
    {
      id: 'smtp_credentials',
      label: 'SMTP Username & Password / App Password',
      done: Boolean(cfg.user && cfg.hasPassword),
      detail:
        cfg.user && cfg.hasPassword
          ? `Credentials saved for ${maskUser(cfg.user)}`
          : 'Enter your SMTP username and app password / API key.',
    },
    {
      id: 'smtp_from',
      label: 'Verified Sender "From" Email Address',
      done: Boolean(cfg.fromEmail && EMAIL_RE.test(cfg.fromEmail)),
      detail: cfg.fromEmail
        ? `Sending as ${cfg.fromName} <${cfg.fromEmail}>`
        : 'Set a valid sender address (e.g. noreply@zedvevo.xyz or your Gmail/Zoho address).',
    },
    {
      id: 'smtp_verified',
      label: 'Live SMTP Handshake Test Passed',
      done: Boolean(cfg.configured && cfg.lastTestOk === true),
      detail:
        cfg.lastTestOk === true
          ? `Verified${cfg.lastTestedAt ? ` (${new Date(cfg.lastTestedAt).toLocaleString()})` : ''}`
          : cfg.lastTestError
          ? `Last check failed: ${cfg.lastTestError}`
          : 'Click "Save & Verify SMTP" or "Send Test Email" to confirm credentials connect cleanly.',
    },
    {
      id: 'supabase_secret_key',
      label: 'Server SUPABASE_SECRET_KEY (for direct Zedvevo SMTP password resets)',
      done: supabaseAdminAuthReady,
      detail: supabaseAdminAuthReady
        ? 'Server can generate Supabase recovery links and send password reset emails directly through your SMTP.'
        : 'Add SUPABASE_SECRET_KEY (Service Role / sb_secret_...) to your server environment (or Admin -> Supabase Sync) so Zedvevo generates recovery links and delivers them directly via your SMTP — otherwise resets still rely on Supabase Dashboard Custom SMTP.',
    },
  ];

  return {
    supabaseUrl: sbCfg.url,
    supabaseAdminAuthReady,
    remainingChecklist,
  };
}

export async function getPublicSmtpStatus(sbToken?: string): Promise<PublicSmtpStatus> {
  const cfg = await getEffectiveSmtpConfig(sbToken);
  const meta = buildSmtpRemainingChecklist(cfg);
  return {
    configured: cfg.configured,
    source: cfg.source,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    userMasked: maskUser(cfg.user),
    userRaw: cfg.user,
    fromEmail: cfg.fromEmail,
    fromName: cfg.fromName,
    hasPassword: cfg.hasPassword,
    updatedAt: cfg.updatedAt,
    lastTestedAt: cfg.lastTestedAt,
    lastTestOk: cfg.lastTestOk,
    lastTestError: cfg.lastTestError,
    supabaseUrl: meta.supabaseUrl,
    supabaseAdminAuthReady: meta.supabaseAdminAuthReady,
    remainingChecklist: meta.remainingChecklist,
  };
}

function createTransporter(cfg: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 15_000,
    tls: {
      minVersion: 'TLSv1.2',
    },
  });
}

function formatNodemailerError(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; response?: string; message?: string } | null;
  const raw = e?.message || (typeof err === 'string' ? err : '');
  const lower = raw.toLowerCase();

  if (e?.code === 'EAUTH' || e?.responseCode === 535 || lower.includes('invalid login') || lower.includes('authentication')) {
    return 'SMTP authentication rejected (535). Check your username and password — Gmail/Yahoo/Zoho require an App Password instead of your normal login password.';
  }
  if (e?.code === 'ETIMEDOUT' || e?.code === 'ESOCKET' || lower.includes('timed out')) {
    return `Connection to SMTP server timed out. Verify Host and Port (${e?.responseCode || '587 STARTTLS vs 465 SSL/TLS'}).`;
  }
  if (e?.code === 'ECONNREFUSED' || e?.code === 'ENOTFOUND') {
    return `Could not reach SMTP host (${e.code}). Check the SMTP hostname and port.`;
  }
  if (lower.includes('wrong version number') || lower.includes('ssl routines')) {
    return 'TLS/SSL mismatch: use SSL ON only for port 465, and SSL OFF (STARTTLS) for port 587 or 2525.';
  }
  if (e?.response) {
    return `${raw || 'SMTP error'} — Server reply: ${String(e.response).slice(0, 220)}`;
  }
  return raw && raw !== '{}' ? raw : 'SMTP connection failed with an empty response. Check Host, Port, SSL mode, and credentials.';
}

export async function saveSmtpConfig(
  input: {
    host?: string;
    port?: number;
    secure?: boolean;
    user?: string;
    pass?: string;
    fromEmail?: string;
    fromName?: string;
    clearPassword?: boolean;
  },
  actor: string,
  sbToken?: string
): Promise<{ ok: boolean; error?: string; verifyOk?: boolean; verifyError?: string; status: PublicSmtpStatus }> {
  const existing = await readStoredSmtpRecord(sbToken);
  const host = sanitizeHost(input.host ?? existing?.host ?? '');
  const portNum = Number(input.port ?? existing?.port ?? 587);
  const port = Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535 ? Math.trunc(portNum) : 587;
  const secure = typeof input.secure === 'boolean' ? input.secure : port === 465;
  const user = (input.user ?? existing?.user ?? '').trim().slice(0, 160);
  const fromEmail = (input.fromEmail ?? existing?.fromEmail ?? user).trim().slice(0, 160);
  const fromName = (input.fromName ?? existing?.fromName ?? 'Zedvevo').trim().slice(0, 80) || 'Zedvevo';

  if (!host) {
    return { ok: false, error: 'SMTP Host is required (e.g. smtp.gmail.com).', status: await getPublicSmtpStatus(sbToken) };
  }
  if (!user) {
    return { ok: false, error: 'SMTP Username is required.', status: await getPublicSmtpStatus(sbToken) };
  }
  if (!fromEmail || !EMAIL_RE.test(fromEmail)) {
    return { ok: false, error: 'Enter a valid Sender "From" Email Address.', status: await getPublicSmtpStatus(sbToken) };
  }

  let encryptedPass = input.clearPassword ? undefined : existing?.encryptedPass;
  const newPass = typeof input.pass === 'string' ? input.pass.trim() : '';
  if (newPass) {
    encryptedPass = encryptSecret(newPass);
  }
  const plainPass = newPass || (encryptedPass ? decryptSecret(encryptedPass) : null) || '';

  let verifyOk = false;
  let verifyError: string | undefined;
  const testedAt = new Date().toISOString();

  if (plainPass) {
    try {
      const transporter = createTransporter({ host, port, secure, user, pass: plainPass });
      await transporter.verify();
      verifyOk = true;
    } catch (err) {
      verifyOk = false;
      verifyError = formatNodemailerError(err);
    }
  } else {
    verifyError = 'SMTP password has not been entered yet.';
  }

  const record: StoredSmtpRecord = {
    host,
    port,
    secure,
    user,
    encryptedPass,
    fromEmail,
    fromName,
    updatedAt: testedAt,
    updatedBy: actor,
    lastTestedAt: testedAt,
    lastTestOk: verifyOk,
    lastTestError: verifyError,
  };

  const encryptedPayload = encryptSecret(JSON.stringify(record));
  const writeRes = await writeEncryptedServerConfigToSupabase(SMTP_CONFIG_ID, encryptedPayload, actor, {
    userAccessToken: sbToken,
  });
  const status = await getPublicSmtpStatus(sbToken);

  if (!writeRes.ok) {
    return {
      ok: false,
      error: writeRes.error || 'Could not persist encrypted SMTP configuration.',
      verifyOk,
      verifyError,
      status,
    };
  }

  return {
    ok: true,
    verifyOk,
    verifyError,
    status,
  };
}

export async function sendSmtpEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  sbToken?: string;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const to = opts.to.trim().toLowerCase();
  if (!EMAIL_RE.test(to)) {
    return { ok: false, error: 'Recipient email address is invalid.' };
  }
  const cfg = await getEffectiveSmtpConfig(opts.sbToken);
  if (!cfg.configured) {
    return {
      ok: false,
      error: 'Custom SMTP is not completely configured yet (check Host, Port, Username, Password, and From Email).',
    };
  }
  try {
    const transporter = createTransporter(cfg);
    const info = await transporter.sendMail({
      from: `"${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
      to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
    });
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    return { ok: false, error: formatNodemailerError(err) };
  }
}

export async function testSmtpConnection(
  testRecipientEmail?: string,
  actor = 'admin',
  sbToken?: string
): Promise<{ ok: boolean; error?: string; message: string; status: PublicSmtpStatus }> {
  const cfg = await getEffectiveSmtpConfig(sbToken);
  if (!cfg.host || !cfg.user || !cfg.hasPassword || !EMAIL_RE.test(cfg.fromEmail)) {
    return {
      ok: false,
      error: 'SMTP settings are incomplete. Fill in Host, Port, Username, Password, and From Email first.',
      message: 'SMTP settings are incomplete.',
      status: await getPublicSmtpStatus(sbToken),
    };
  }

  const testedAt = new Date().toISOString();
  let testOk = false;
  let testErr: string | undefined;

  try {
    const transporter = createTransporter(cfg);
    await transporter.verify();
    if (testRecipientEmail && EMAIL_RE.test(testRecipientEmail.trim())) {
      await transporter.sendMail({
        from: `"${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
        to: testRecipientEmail.trim().toLowerCase(),
        subject: 'Zedvevo SMTP Verification Test',
        text: `Your Zedvevo SMTP mail server (${cfg.host}:${cfg.port}) is connected and working properly.`,
        html: `<div style="font-family:system-ui,sans-serif;background:#120520;color:#fff;padding:24px;border-radius:16px;border:1px solid #A855F7;">
          <h2 style="margin:0 0 8px;color:#FACC15;">Zedvevo SMTP Connected</h2>
          <p style="margin:0 0 12px;font-size:14px;color:#E9D5FF;">Your custom SMTP server (<strong>${cfg.host}:${cfg.port}</strong>) verified cleanly and can deliver password reset &amp; account emails.</p>
          <p style="margin:0;font-size:12px;color:#C4B5FD;">Tested at ${testedAt}</p>
        </div>`,
      });
    }
    testOk = true;
  } catch (err) {
    testOk = false;
    testErr = formatNodemailerError(err);
  }

  // Persist lastTestOk / lastTestError if stored record exists
  const existing = await readStoredSmtpRecord(sbToken);
  if (existing) {
    const updatedRecord: StoredSmtpRecord = {
      ...existing,
      lastTestedAt: testedAt,
      lastTestOk: testOk,
      lastTestError: testErr,
    };
    await writeEncryptedServerConfigToSupabase(
      SMTP_CONFIG_ID,
      encryptSecret(JSON.stringify(updatedRecord)),
      actor,
      { userAccessToken: sbToken }
    ).catch(() => {});
  }

  const status = await getPublicSmtpStatus(sbToken);
  if (!testOk) {
    return {
      ok: false,
      error: testErr || 'SMTP verification failed.',
      message: testErr || 'SMTP verification failed.',
      status,
    };
  }

  return {
    ok: true,
    message: testRecipientEmail
      ? `SMTP verified and test email sent to ${testRecipientEmail.trim().toLowerCase()}!`
      : `SMTP handshake succeeded (${cfg.host}:${cfg.port}).`,
    status,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveSafeRedirectUrl(requested?: string): string {
  const fallbackOrigin = (process.env['APP_URL'] || 'https://zedvevo.xyz').trim().replace(/\/+$/, '');
  const candidate = (requested || '').trim();
  if (!candidate) return `${fallbackOrigin}/`;
  try {
    const parsed = new URL(candidate);
    if (!/^https?:$/i.test(parsed.protocol)) return `${fallbackOrigin}/`;
    const host = parsed.hostname.toLowerCase();
    const fallbackHost = (() => {
      try {
        return new URL(fallbackOrigin).hostname.toLowerCase();
      } catch {
        return 'zedvevo.xyz';
      }
    })();
    if (
      host === fallbackHost ||
      host === 'zedvevo.xyz' ||
      host.endsWith('.zedvevo.xyz') ||
      host.endsWith('.run.app') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return `${parsed.origin}/`;
    }
  } catch {
    // fallback below
  }
  return `${fallbackOrigin}/`;
}

export async function sendPasswordResetViaServer(
  rawEmail: string,
  requestedRedirectTo?: string
): Promise<{
  ok: boolean;
  status: number;
  delivery?: 'smtp' | 'supabase_auth';
  message?: string;
  error?: string;
  code?: string;
  remaining?: SmtpRemainingStep[];
}> {
  const cleanEmail = (rawEmail || '').trim().toLowerCase();
  if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
    return { ok: false, status: 400, code: 'auth/invalid-email', error: 'Please enter a valid email address.' };
  }

  const redirectTo = resolveSafeRedirectUrl(requestedRedirectTo);
  const smtpCfg = await getEffectiveSmtpConfig();
  const writer = getSupabaseWriteClient();
  const sbCfg = getServerSupabaseConfig();
  const meta = buildSmtpRemainingChecklist(smtpCfg);

  // Path A: Direct recovery link generation + Custom SMTP delivery when both SMTP & SUPABASE_SECRET_KEY are active
  if (smtpCfg.configured && writer) {
    try {
      const { data, error } = await writer.auth.admin.generateLink({
        type: 'recovery',
        email: cleanEmail,
        options: { redirectTo },
      });

      if (error || !data?.properties?.action_link) {
        const msg = (error?.message || '').trim();
        const lower = msg.toLowerCase();
        if (lower.includes('user not found') || lower.includes('unable to find user')) {
          return {
            ok: false,
            status: 404,
            code: 'auth/user-not-found',
            error: 'No account found with this email address. Please create an account or sign in with Google.',
          };
        }
        return {
          ok: false,
          status: 400,
          code: (error as { code?: string } | null)?.code,
          error: msg && msg !== '{}' ? msg : 'Unable to generate a password recovery link for this account.',
          remaining: meta.remainingChecklist.filter((r) => !r.done),
        };
      }

      const actionLink = data.properties.action_link;
      const safeUrl = escapeHtml(actionLink);
      const sendRes = await sendSmtpEmail({
        to: cleanEmail,
        subject: 'Reset your Zedvevo password',
        text: `Reset your Zedvevo password using this link:\n\n${actionLink}\n\nIf you did not request this, you can safely ignore this email.`,
        html: `<div style="font-family:system-ui,-apple-system,sans-serif;background:#120520;color:#ffffff;padding:28px;border-radius:18px;border:1px solid #9333EA;max-width:520px;margin:0 auto;">
          <h2 style="margin:0 0 10px;color:#FACC15;font-size:20px;">Zedvevo Password Reset</h2>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#E9D5FF;">Tap the button below to choose a new password for <strong>${escapeHtml(cleanEmail)}</strong>.</p>
          <p style="margin:0 0 20px;">
            <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#FACC15;color:#190830;font-weight:800;font-size:14px;text-decoration:none;">Set / Reset Password</a>
          </p>
          <p style="margin:0;font-size:12px;color:#C4B5FD;word-break:break-all;">Or copy and open this link:<br/>${safeUrl}</p>
        </div>`,
      });

      if (!sendRes.ok) {
        return {
          ok: false,
          status: 502,
          code: 'smtp_delivery_failed',
          error: sendRes.error || 'SMTP failed to deliver the password reset email.',
          remaining: meta.remainingChecklist.filter((r) => !r.done),
        };
      }

      return {
        ok: true,
        status: 200,
        delivery: 'smtp',
        message: 'Password reset link sent via Zedvevo SMTP! Check your inbox and spam folder.',
      };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        code: 'smtp_delivery_failed',
        error: formatNodemailerError(err),
        remaining: meta.remainingChecklist.filter((r) => !r.done),
      };
    }
  }

  // Path B: Fall back to Supabase Auth /auth/v1/recover endpoint, safely unwrapping empty {} / 504 errors
  if (!sbCfg.url || !sbCfg.publishableKey) {
    return {
      ok: false,
      status: 503,
      code: 'auth/configuration-not-found',
      error: 'Authentication mail service is not configured yet.',
      remaining: meta.remainingChecklist.filter((r) => !r.done),
    };
  }

  try {
    const resp = await fetch(`${sbCfg.url}/auth/v1/recover`, {
      method: 'POST',
      headers: {
        apikey: sbCfg.publishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: cleanEmail,
        redirect_to: redirectTo,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const rawText = (await resp.text().catch(() => '')).trim();
    let parsed: { msg?: string; message?: string; error_description?: string; error?: string; code?: string; error_code?: string } = {};
    if (rawText.startsWith('{') && rawText.endsWith('}')) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        // leave empty
      }
    }

    if (resp.ok) {
      return {
        ok: true,
        status: 200,
        delivery: 'supabase_auth',
        message: 'Password reset email sent! Check your inbox and spam folder.',
      };
    }

    const upstreamMsg = (
      parsed.msg ||
      parsed.message ||
      parsed.error_description ||
      parsed.error ||
      ''
    ).trim();
    const upstreamCode = (parsed.error_code || parsed.code || '').trim();
    const isEmptyOrTimeout =
      !upstreamMsg ||
      upstreamMsg === '{}' ||
      resp.status === 504 ||
      resp.status === 502 ||
      resp.status === 503 ||
      /timeout|gateway|sending recovery email|smtp/i.test(upstreamMsg);

    if (upstreamCode === 'over_email_send_rate_limit' || /email rate limit/i.test(upstreamMsg)) {
      return {
        ok: false,
        status: 429,
        code: 'over_email_send_rate_limit',
        error:
          'Supabase built-in email hourly limit reached. Configure SMTP in Admin -> System Operations (plus SUPABASE_SECRET_KEY) or Custom SMTP in Supabase Dashboard to send unlimited reset emails.',
        remaining: meta.remainingChecklist.filter((r) => !r.done),
      };
    }

    if (isEmptyOrTimeout) {
      const customExplanation =
        smtpCfg.configured && !meta.supabaseAdminAuthReady
          ? 'Your SMTP settings are saved, but the server still needs SUPABASE_SECRET_KEY (or Service Role key) to deliver recovery emails directly via your SMTP; meanwhile Supabase Auth returned an empty/timed-out SMTP response ({}).'
          : !smtpCfg.configured
          ? 'The mail server timed out or returned an empty response ({}). Verify your SMTP Host, Port (587 STARTTLS / 465 SSL), Username, App Password, and Sender Email in Admin -> System Operations -> Email Delivery & SMTP Settings (or Supabase Dashboard -> Authentication -> SMTP Settings).'
          : 'The mail server timed out or returned an empty response ({}). Check your SMTP connection using "Send Test Email" in Admin -> System Operations.';
      return {
        ok: false,
        status: 502,
        code: 'smtp_gateway_timeout',
        error: customExplanation,
        remaining: meta.remainingChecklist.filter((r) => !r.done),
      };
    }

    return {
      ok: false,
      status: resp.status >= 400 ? resp.status : 400,
      code: upstreamCode || undefined,
      error: upstreamMsg,
      remaining: meta.remainingChecklist.filter((r) => !r.done),
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err || '');
    const isTimeout = /timeout|abort/i.test(raw);
    return {
      ok: false,
      status: 504,
      code: isTimeout ? 'smtp_gateway_timeout' : 'auth/network-request-failed',
      error: isTimeout
        ? 'The email server timed out waiting for SMTP delivery. Check your SMTP Host, Port (587 TLS / 465 SSL), Username, and App Password in Admin -> System Operations -> Email Delivery & SMTP Settings.'
        : raw && raw !== '{}'
        ? raw
        : 'Unable to reach the authentication mail service. Please try again.',
      remaining: meta.remainingChecklist.filter((r) => !r.done),
    };
  }
}
