import { createClient } from '@supabase/supabase-js'

const envUrl = import.meta.env.VITE_SUPABASE_URL
const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY

const isPlaceholder = (val: string | undefined) => !val || val.includes('your-project-ref') || val.includes('your-anon-key-here') || val.includes('mock.supabase.co')

export const isConfigured = !!(
  envUrl &&
  envKey &&
  !isPlaceholder(envUrl) &&
  !isPlaceholder(envKey)
)

const supabaseUrl = isConfigured
  ? envUrl
  : 'https://dgugpfpotxwyoiycracf.supabase.co'

const supabaseAnonKey = isConfigured
  ? envKey
  : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRndWdwZnBvdHh3eW9peWNyYWNmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU0ODA1NDUsImV4cCI6MjEwMTA1NjU0NX0.6g-0LXv-uKwe2IxKrxa8LMJBDbd6qNKSYeLa-4_87Sk'

// In-memory queue lock implementation to prevent browser Web Locks API collisions and "lock was stolen" errors
const memoryLocks = new Map<string, Promise<unknown>>();
async function memoryLock<R>(name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> {
  const previous = memoryLocks.get(name) || Promise.resolve();
  let release: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  
  memoryLocks.set(name, (async () => {
    try {
      await previous;
    } catch {
      // Ignore errors from previous lock holders
    }
    await current;
  })());

  try {
    await previous.catch(() => {});
    return await fn();
  } finally {
    release!();
  }
}

const unconfiguredFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headersObj = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  const accept = headersObj.get('accept') || '';

  if (url.includes('/auth/v1/')) {
    if (method === 'GET' && url.includes('/user')) {
      return new Response(JSON.stringify({ user: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({ error: 'auth_not_configured', error_description: 'Authentication is handled through Firebase Auth.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (accept.includes('application/vnd.pgrst.object+json')) {
    return new Response(
      JSON.stringify({ code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'Cannot coerce the result to a single JSON object' }),
      { status: 406, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return new Response('[]', {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' },
  });
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: isConfigured,
    persistSession: isConfigured,
    detectSessionInUrl: isConfigured,
    lock: memoryLock,
  },
  ...(isConfigured ? {} : { global: { fetch: unconfiguredFetch } }),
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
})

if (!isConfigured) {
  const createNoopChannel = (topic: string) => {
    const ch: any = {
      topic,
      on: () => ch,
      subscribe: (cb?: (status: string) => void) => {
        if (typeof cb === 'function') cb('CLOSED');
        return ch;
      },
      unsubscribe: async () => 'ok' as const,
      send: async () => 'ok' as const,
      track: async () => 'ok' as const,
      untrack: async () => 'ok' as const,
      presenceState: () => ({}),
    };
    return ch;
  };
  (supabase as any).channel = (topic: string) => createNoopChannel(topic);
  (supabase as any).removeChannel = async () => 'ok';
  (supabase as any).removeAllChannels = async () => [];
}

export function clearStaleAuthStorage() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('sb-') || key.includes('supabase') || key.includes('auth-token') || key === 'zedvevo-auth')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (err) {
    console.warn('Failed to clear stale auth storage:', err);
  }
}

export type Tables = {
  profiles: Profile
  artists: Artist
  albums: Album
  songs: Song
  videos: Video
  playlists: Playlist
  playlist_songs: PlaylistSong
  favorites: Favorite
  follows: Follow
  plays: Play
  downloads: Download
  purchases: Purchase
  payments: Payment
  events: Event
  tickets: Ticket
  merchandise: Merchandise
  orders: Order
  order_items: OrderItem
  cart_items: CartItem
  comments: Comment
  notifications: Notification
  categories: Category
  hero_sliders: HeroSlider
  device_music: DeviceMusic
  artist_subscriptions: ArtistSubscription
  site_settings: SiteSetting
  sponsors: Sponsor
  advertisements: Advertisement
  audit_logs: AuditLog
}

export interface Profile {
  id: string
  email: string
  full_name: string | null
  username: string | null
  avatar_url: string | null
  bio: string | null
  role: 'super_admin' | 'admin' | 'artist' | 'user'
  is_artist: boolean
  is_verified: boolean
  social_links: Record<string, string>
  preferences: Record<string, unknown>
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface Artist {
  id: string
  user_id: string
  name?: string
  stage_name: string
  bio: string | null
  avatar_url?: string | null
  cover_url?: string | null
  cover_image_url: string | null
  website: string | null
  social_links: Record<string, string>
  monthly_listeners: number
  total_streams: number
  total_followers: number
  verified: boolean
  featured: boolean
  is_featured?: boolean
  play_count?: number
  genre?: string | null
  created_at: string
  updated_at?: string
  user?: Profile
}

export interface Album {
  id: string
  artist_id: string
  title: string
  slug: string
  description: string | null
  cover_url: string | null
  genre_id: string | null
  album_type: 'single' | 'ep' | 'album'
  release_date: string | null
  price: number
  currency: string
  access: 'free' | 'premium'
  track_count: number
  total_duration: number
  total_streams: number
  is_featured: boolean
  is_explicit: boolean
  created_at: string
  updated_at: string
  deleted_at: string | null
  artist?: Artist
  songs?: Song[]
  genre?: Category
}

export interface Song {
  id: string
  artist_id: string
  album_id: string | null
  title: string
  slug: string
  description: string | null
  audio_url: string
  cover_url: string | null
  duration: number
  genre_id: string | null
  price: number
  currency: string
  access: 'free' | 'premium'
  lyrics: string | null
  isrc: string | null
  is_featured: boolean
  is_explicit: boolean
  play_count: number
  download_count: number
  created_at: string
  updated_at: string
  deleted_at: string | null
  artist?: Artist
  album?: Album
  genre?: Category
}

export interface Video {
  id: string
  artist_id: string
  song_id: string | null
  title: string
  slug: string
  description: string | null
  video_url: string
  thumbnail_url: string | null
  duration: number
  quality: Record<string, boolean>
  genre_id: string | null
  price: number
  currency: string
  access: 'free' | 'premium'
  view_count: number
  download_count: number
  is_featured: boolean
  is_music_video: boolean
  created_at: string
  updated_at: string
  deleted_at: string | null
  artist?: Artist
  song?: Song
  genre?: Category
}

export interface Playlist {
  id: string
  user_id: string
  title: string
  description: string | null
  cover_url: string | null
  is_public: boolean
  is_featured: boolean
  song_count: number
  total_duration: number
  created_at: string
  updated_at: string
  deleted_at: string | null
  user?: Profile
  songs?: (PlaylistSong & { song: Song })[]
}

export interface PlaylistSong {
  id: string
  playlist_id: string
  song_id: string
  position: number
  added_at: string
}

export interface Favorite {
  id: string
  user_id: string
  song_id: string | null
  video_id: string | null
  album_id: string | null
  artist_id: string | null
  created_at: string
  song?: Song
  video?: Video
  album?: Album
  artist?: Artist
}

export interface Follow {
  id: string
  follower_id: string
  artist_id: string
  created_at: string
  follower?: Profile
  artist?: Artist
}

export interface Play {
  id: string
  user_id: string | null
  song_id: string | null
  video_id: string | null
  device_id: string | null
  played_at: string
  duration_played: number | null
  completed: boolean
}

export interface Download {
  id: string
  user_id: string
  song_id: string | null
  video_id: string | null
  downloaded_at: string
  device_info: Record<string, unknown>
}

export interface Purchase {
  id: string
  user_id: string
  item_type: string
  item_id: string
  price: number
  currency: string
  payment_id: string | null
  purchased_at: string
  created_at: string
}

export interface Payment {
  id: string
  user_id: string
  amount: number
  currency: string
  payment_method: string | null
  payment_type: string
  reference_id: string | null
  external_id: string | null
  status: 'pending' | 'completed' | 'failed' | 'refunded'
  metadata: Record<string, unknown>
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface Event {
  id: string
  artist_id: string
  title: string
  slug: string
  description: string | null
  banner_url: string | null
  venue: string
  address: string | null
  city: string | null
  country: string
  event_date: string
  doors_open: string | null
  ticket_price: number
  currency: string
  total_tickets: number
  tickets_sold: number
  is_active: boolean
  is_featured: boolean
  created_at: string
  updated_at: string
  artist?: Artist
}

export interface Ticket {
  id: string
  event_id: string
  user_id: string | null
  ticket_type: string
  ticket_number: string
  qr_code: string | null
  status: 'available' | 'sold' | 'used' | 'cancelled'
  price: number
  currency: string
  payment_id: string | null
  purchased_at: string | null
  used_at: string | null
  created_at: string
  event?: Event
  user?: Profile
}

export interface Merchandise {
  id: string
  seller_id: string
  artist_id: string | null
  title: string
  slug: string
  description: string | null
  category: string
  price: number
  currency: string
  stock: number
  sold_count: number
  images: string[]
  sizes: string[]
  colors: string[]
  is_active: boolean
  is_featured: boolean
  created_at: string
  updated_at: string
  deleted_at: string | null
  seller?: Profile
  artist?: Artist
}

export interface Order {
  id: string
  user_id: string
  status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled'
  subtotal: number
  shipping_fee: number
  total: number
  currency: string
  shipping_address: ShippingAddress | null
  payment_id: string | null
  notes: string | null
  created_at: string
  updated_at: string
  user?: Profile
  items?: OrderItem[]
}

export interface OrderItem {
  id: string
  order_id: string
  merchandise_id: string
  quantity: number
  unit_price: number
  total_price: number
  size: string | null
  color: string | null
  created_at: string
  merchandise?: Merchandise
}

export interface ShippingAddress {
  name: string
  phone: string
  address: string
  city: string
  province: string
  country: string
  postal_code?: string
}

export interface CartItem {
  id: string
  user_id: string
  merchandise_id: string
  quantity: number
  size: string | null
  color: string | null
  created_at: string
  merchandise?: Merchandise
}

export interface Comment {
  id: string
  user_id: string
  song_id: string | null
  video_id: string | null
  content: string
  parent_id: string | null
  likes_count: number
  created_at: string
  updated_at: string
  user?: Profile
  replies?: Comment[]
}

export interface Notification {
  id: string
  user_id: string
  type: string
  title: string
  message: string | null
  data: Record<string, unknown>
  is_read: boolean
  read_at: string | null
  created_at: string
}

export interface Category {
  id: string
  name: string
  slug: string
  description: string | null
  icon: string | null
  image_url: string | null
  parent_id: string | null
  sort_order: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface HeroSlider {
  id: string
  title: string
  subtitle: string | null
  image_url: string
  button_text: string | null
  button_link: string | null
  button_color: string
  is_active: boolean
  scheduled_start: string | null
  scheduled_end: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

export interface DeviceMusic {
  id: string
  user_id: string
  file_name: string
  file_path: string
  title: string | null
  artist: string | null
  album: string | null
  duration: number | null
  file_size: number | null
  mime_type: string | null
  metadata: Record<string, unknown>
  last_played: string | null
  play_count: number
  created_at: string
}

export interface ArtistSubscription {
  id: string
  user_id: string
  plan: 'daily' | 'weekly' | 'annual'
  status: 'active' | 'expired' | 'cancelled' | 'pending'
  start_date: string | null
  end_date: string | null
  song_limit: number | null
  upload_count: number
  price: number
  currency: string
  payment_id: string | null
  auto_renew: boolean
  created_at: string
  updated_at: string
}

export interface SiteSetting {
  id: string
  key: string
  value: unknown
  description: string | null
  updated_at: string
}

export interface Sponsor {
  id: string
  name: string
  headline?: string | null
  logo_url: string | null
  banner_url?: string | null
  website?: string | null
  website_url?: string | null
  cta_text?: string | null
  cta_url?: string | null
  tier: string
  is_active: boolean
  sort_order?: number
  display_order?: number
  position?: string
  created_at: string
}

export interface Advertisement {
  id: string
  title: string
  image_url: string
  link: string | null
  position: string
  start_date: string | null
  end_date: string | null
  is_active: boolean
  clicks_count: number
  impressions_count: number
  created_at: string
}

export interface AuditLog {
  id: string
  user_id: string | null
  action: string
  table_name: string | null
  record_id: string | null
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  ip_address: string | null
  user_agent: string | null
  created_at: string
}

export type TablesInsert<T extends keyof Tables> = Omit<Tables[T], 'id' | 'created_at' | 'updated_at'>
export type TablesUpdate<T extends keyof Tables> = Partial<Omit<Tables[T], 'id' | 'created_at'>>
