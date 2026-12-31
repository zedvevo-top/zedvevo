import { auth } from '../lib/supabaseAuthCompat';
import { getSupabaseAccessToken } from '../lib/supabase';

export interface PlatformPricingResponse {
  songPublishFeeZmw: number;
  videoPublishFeeZmw: number;
  albumPublishFeeZmw: number;
  distributionFeeZmw: number;
  annualPlanFeeZmw: number;
  requireUploadFee: boolean;
  effectiveSongFeeZmw: number;
  effectiveVideoFeeZmw: number;
  effectiveAlbumFeeZmw: number;
}

export async function adminUpdatePricingApi(patch: {
  songPublishFeeZmw?: number;
  videoPublishFeeZmw?: number;
  albumPublishFeeZmw?: number;
  distributionFeeZmw?: number;
  annualPlanFeeZmw?: number;
  requireUploadFee?: boolean;
}): Promise<{ ok: boolean; pricing: PlatformPricingResponse }> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator sign-in required.');
  const token = await user.getIdToken();
  const sbToken = await getSupabaseAccessToken().catch(() => null);
  const res = await fetch('/api/admin/pricing', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(sbToken ? { 'X-Supabase-Access-Token': sbToken } : {}),
    },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    pricing?: PlatformPricingResponse;
    error?: string;
  };
  if (!res.ok || !data.pricing) {
    throw new Error(data.error || 'Could not update platform pricing.');
  }
  return { ok: true, pricing: data.pricing };
}
