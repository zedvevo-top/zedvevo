import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import supabaseConfigFile from '../../supabase-applet-config.json';

export const SUPABASE_TABLES = [
  'public_profiles',
  'artist_profiles',
  'music_tracks',
  'albums',
  'playlists',
  'podcasts',
  'podcast_episodes',
  'weekly_top_songs',
  'advertisements',
  'advertising_campaigns',
  'videos',
  'feed_posts',
  'hero_banners',
  'awards_campaigns',
  'award_categories',
  'award_nominees',
  'app_settings',
] as const;

export type SupabaseTableName = (typeof SUPABASE_TABLES)[number];

export interface SupabaseConfigInfo {
  url: string;
  publishableKey: string;
  realtimeEnabled: boolean;
  configured: boolean;
}

export function getSupabaseConfig(): SupabaseConfigInfo {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_SUPABASE_URL || '').trim()
      : '';
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()
      : '';
  const fileUrl = String((supabaseConfigFile as { url?: string })?.url || '').trim();
  const fileKey = String((supabaseConfigFile as { publishableKey?: string })?.publishableKey || '').trim();
  const url = (envUrl || fileUrl).replace(/\/+$/, '');
  const publishableKey = envKey || fileKey;
  const realtimeEnabled = (supabaseConfigFile as { realtimeEnabled?: boolean })?.realtimeEnabled !== false;
  return {
    url,
    publishableKey,
    realtimeEnabled,
    configured: Boolean(url && publishableKey),
  };
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;
  try {
    cachedClient = createClient(cfg.url, cfg.publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    return cachedClient;
  } catch (err) {
    console.warn('[supabase] Failed to initialize client:', err);
    return null;
  }
}

export interface SupabaseCatalogRow {
  id: string;
  payload: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export type SupabaseCatalogSnapshot = Partial<Record<SupabaseTableName, Record<string, unknown>[]>>;

export async function fetchSupabaseTableRows(
  table: SupabaseTableName,
  limitCount = 1000
): Promise<Record<string, unknown>[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client.from(table).select('id, payload, updated_at').limit(limitCount);
  if (error || !Array.isArray(data)) return [];
  return data
    .map((row: SupabaseCatalogRow) => {
      if (row.payload && typeof row.payload === 'object') {
        const merged = { ...row.payload };
        if (!merged.id && row.id) merged.id = row.id;
        return merged;
      }
      return null;
    })
    .filter((item): item is Record<string, unknown> => item !== null);
}

export async function fetchAllSupabaseCatalog(): Promise<SupabaseCatalogSnapshot> {
  const client = getSupabaseClient();
  if (!client) return {};
  const entries = await Promise.all(
    SUPABASE_TABLES.map(async (table) => {
      try {
        const rows = await fetchSupabaseTableRows(table, table === 'app_settings' ? 50 : 1000);
        return [table, rows] as const;
      } catch {
        return [table, [] as Record<string, unknown>[]] as const;
      }
    })
  );
  const snapshot: SupabaseCatalogSnapshot = {};
  for (const [table, rows] of entries) {
    if (rows.length > 0) {
      snapshot[table] = rows;
    }
  }
  return snapshot;
}

export async function fetchSupabaseTableCounts(): Promise<Record<SupabaseTableName, number>> {
  const client = getSupabaseClient();
  const counts = {} as Record<SupabaseTableName, number>;
  for (const table of SUPABASE_TABLES) counts[table] = 0;
  if (!client) return counts;

  await Promise.all(
    SUPABASE_TABLES.map(async (table) => {
      try {
        const { count, error } = await client
          .from(table)
          .select('id', { count: 'exact', head: true });
        if (!error && typeof count === 'number') {
          counts[table] = count;
        }
      } catch {
        // Leave as 0 on transient error
      }
    })
  );
  return counts;
}

export type SupabaseRealtimeStatus = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR' | 'CONNECTING';

export interface SupabaseRealtimeEvent {
  table: SupabaseTableName;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  id: string;
  record: Record<string, unknown> | null;
}

export function subscribeSupabaseRealtime(
  onChange: (event: SupabaseRealtimeEvent) => void,
  onStatus?: (status: SupabaseRealtimeStatus) => void
): () => void {
  const cfg = getSupabaseConfig();
  const client = getSupabaseClient();
  if (!client || !cfg.realtimeEnabled) {
    onStatus?.('CLOSED');
    return () => {};
  }

  onStatus?.('CONNECTING');
  let channel: RealtimeChannel = client.channel('zedvevo-realtime-sync');

  for (const table of SUPABASE_TABLES) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table },
      (payload) => {
        const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
        const nextRow = (payload.new || {}) as SupabaseCatalogRow;
        const oldRow = (payload.old || {}) as { id?: string };
        const id = String(nextRow.id || oldRow.id || '');
        if (!id) return;
        const record =
          eventType === 'DELETE'
            ? null
            : nextRow.payload && typeof nextRow.payload === 'object'
              ? { ...nextRow.payload, id: nextRow.payload.id || id }
              : null;
        onChange({ table, eventType, id, record });
      }
    );
  }

  channel.subscribe((status) => {
    onStatus?.(status as SupabaseRealtimeStatus);
  });

  return () => {
    try {
      void client.removeChannel(channel);
    } catch {
      // Ignore cleanup error
    }
  };
}
