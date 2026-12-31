import { auth } from '../lib/supabaseAuthCompat';
import type { ActivityLog, AdminLog } from '../types';

async function getBearerToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export async function recordAdminLogToServer(input: {
  action: string;
  targetType: string;
  targetId?: string;
  details?: string;
}): Promise<AdminLog | null> {
  const token = await getBearerToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/audit-logs/record', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        kind: 'admin',
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        details: input.details,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { entry?: AdminLog } | null;
    return data?.entry || null;
  } catch {
    return null;
  }
}

export async function recordActivityLogToServer(input: {
  actionType: string;
  affectedRecordId: string;
  targetType?: string;
  details?: string;
  previousValues?: unknown;
  newValues?: unknown;
  userId?: string;
}): Promise<ActivityLog | null> {
  const token = await getBearerToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/audit-logs/record', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        kind: 'activity',
        actionType: input.actionType,
        affectedRecordId: input.affectedRecordId,
        targetType: input.targetType,
        details: input.details,
        previousValues: input.previousValues,
        newValues: input.newValues,
        ...(input.userId ? { userId: input.userId } : {}),
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { entry?: ActivityLog } | null;
    return data?.entry || null;
  } catch {
    return null;
  }
}

export async function fetchServerAuditLogs(): Promise<{
  activityLogs: ActivityLog[];
  adminLogs: AdminLog[];
} | null> {
  const token = await getBearerToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/admin/audit-logs', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      activityLogs?: ActivityLog[];
      adminLogs?: AdminLog[];
    } | null;
    if (!data) return null;
    return {
      activityLogs: Array.isArray(data.activityLogs) ? data.activityLogs : [],
      adminLogs: Array.isArray(data.adminLogs) ? data.adminLogs : [],
    };
  } catch {
    return null;
  }
}

export async function initiateLipilaCardPaymentApi(params: {
  purpose: 'song' | 'video' | 'membership';
  uploadId?: string;
  title?: string;
  countryCode: string;
  countryName: string;
  currency: string;
  customerName?: string;
  customerEmail?: string;
  phoneNumber?: string;
  city?: string;
}): Promise<{
  ok: boolean;
  paymentReference: string;
  providerTransactionId?: string;
  checkoutUrl?: string;
  amount: number;
  currency: string;
  message?: string;
  error?: string;
}> {
  const token = await getBearerToken();
  if (!token) {
    throw new Error('Please sign in to complete your Visa/Mastercard payment.');
  }
  const res = await fetch('/api/payments/lipila/initiate-card', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    paymentReference?: string;
    providerTransactionId?: string;
    checkoutUrl?: string;
    amount?: number;
    currency?: string;
    message?: string;
    error?: string;
  };
  if (!res.ok || !data.paymentReference) {
    throw new Error(data.error || 'Visa/Mastercard checkout could not be started.');
  }
  return {
    ok: true,
    paymentReference: data.paymentReference,
    providerTransactionId: data.providerTransactionId,
    checkoutUrl: data.checkoutUrl,
    amount: Number(data.amount || 0),
    currency: String(data.currency || 'ZMW'),
    message: data.message,
  };
}
