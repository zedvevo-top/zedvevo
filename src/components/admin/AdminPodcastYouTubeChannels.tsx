import React, { useEffect, useState } from 'react';
import { Tv, RefreshCw, Trash2, Plus, ExternalLink, Radio } from 'lucide-react';
import { auth } from '../../lib/supabaseAuthCompat';
import { getSupabaseAccessToken } from '../../lib/supabase';
import { SmartImage } from '../SmartImage';

export interface ConnectedPodcastChannel {
  id: string;
  channelUrl: string;
  channelId?: string;
  title: string;
  avatarUrl?: string;
  category?: string;
  videoCount: number;
  lastSyncedAt: string;
  createdAt: string;
}

interface AdminPodcastYouTubeChannelsProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

async function getAdminHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => undefined);
  }
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const sbToken = await getSupabaseAccessToken().catch(() => null);
  if (sbToken) headers['X-Supabase-Access-Token'] = sbToken;
  return headers;
}

export const AdminPodcastYouTubeChannels: React.FC<AdminPodcastYouTubeChannelsProps> = ({
  onSuccess,
  onError,
}) => {
  const [channels, setChannels] = useState<ConnectedPodcastChannel[]>([]);
  const [channelUrl, setChannelUrl] = useState('');
  const [category, setCategory] = useState('Music Talk');
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const loadChannels = async (refresh = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/podcasts/youtube-channels${refresh ? '?refresh=true' : ''}`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        channels?: ConnectedPodcastChannel[];
      } | null;
      if (data?.ok && Array.isArray(data.channels)) {
        setChannels(data.channels);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadChannels(false);
  }, []);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = channelUrl.trim();
    if (!trimmed) return;
    setConnecting(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/podcasts/youtube-channels', {
        method: 'POST',
        headers,
        body: JSON.stringify({ channelUrl: trimmed, category }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        channel?: ConnectedPodcastChannel;
        channels?: ConnectedPodcastChannel[];
        videos?: unknown[];
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not connect YouTube channel.');
      }
      if (Array.isArray(data.channels)) {
        setChannels(data.channels);
      } else {
        await loadChannels(true);
      }
      setChannelUrl('');
      onSuccess(
        `Connected "${data.channel?.title || 'YouTube channel'}" with ${data.videos?.length ?? data.channel?.videoCount ?? 0} live videos!`
      );
    } catch (err) {
      onError(err, 'Failed to connect YouTube podcast channel.');
    } finally {
      setConnecting(false);
    }
  };

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/podcasts/youtube-channels/sync', {
        method: 'POST',
        headers,
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        channels?: ConnectedPodcastChannel[];
        videos?: unknown[];
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to sync YouTube channels.');
      }
      if (Array.isArray(data.channels)) setChannels(data.channels);
      onSuccess(`Synced ${data.channels?.length || 0} channel(s) · ${data.videos?.length || 0} live videos loaded.`);
    } catch (err) {
      onError(err, 'Failed to sync YouTube podcast channels.');
    } finally {
      setSyncing(false);
    }
  };

  const handleRemove = async (ch: ConnectedPodcastChannel) => {
    setRemovingId(ch.id);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch(`/api/admin/podcasts/youtube-channels/${encodeURIComponent(ch.id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        channels?: ConnectedPodcastChannel[];
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not remove YouTube channel.');
      }
      setChannels(Array.isArray(data.channels) ? data.channels : channels.filter((c) => c.id !== ch.id));
      onSuccess(`Disconnected "${ch.title}".`);
    } catch (err) {
      onError(err, 'Failed to disconnect YouTube channel.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="ios-card p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
            <Tv className="w-4 h-4 text-[#236BCE]" /> Connected Podcast YouTube Channels (Real-Time)
          </h3>
          <p className="text-xs text-[#5A6B82] mt-0.5">
            Connect any YouTube podcast channel URL or @handle to automatically fetch and stream new videos live on the Podcasts page.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSyncAll()}
          disabled={syncing || loading || channels.length === 0}
          className="px-3.5 py-2 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#236BCE] ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : 'Sync All Live'}
        </button>
      </div>

      <form onSubmit={handleConnect} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <input
          type="text"
          required
          value={channelUrl}
          onChange={(e) => setChannelUrl(e.target.value)}
          placeholder="https://www.youtube.com/@ChannelName or channel link"
          className="sm:col-span-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2.5 text-xs text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE]/30"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2.5 text-xs font-semibold text-[#142238]"
        >
          <option value="Music Talk">Music Talk</option>
          <option value="Interviews">Interviews</option>
          <option value="Culture">Culture</option>
          <option value="Industry">Industry</option>
          <option value="Comedy">Comedy</option>
          <option value="Lifestyle">Lifestyle</option>
          <option value="Faith & Motivation">Faith &amp; Motivation</option>
        </select>
        <button
          type="submit"
          disabled={connecting || !channelUrl.trim()}
          className="bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold px-4 py-2.5 rounded-xl text-xs inline-flex items-center justify-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          {connecting ? 'Connecting...' : 'Connect Channel'}
        </button>
      </form>

      {loading && channels.length === 0 ? (
        <p className="text-xs text-[#5A6B82]">Loading connected YouTube channels...</p>
      ) : channels.length === 0 ? (
        <div className="rounded-2xl bg-[#F5F7FA] border border-dashed border-[#DCE6F2] p-5 text-center space-y-1">
          <Radio className="w-6 h-6 text-[#236BCE] mx-auto" />
          <p className="text-xs font-bold text-[#071B3A]">No YouTube channels connected yet</p>
          <p className="text-[11px] text-[#5A6B82]">
            Paste any podcast YouTube channel URL above to start streaming its latest episodes in real time.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {channels.map((ch) => (
            <div
              key={ch.id}
              className="flex items-center justify-between gap-3 rounded-2xl bg-[#F8FAFC] border border-[#DCE6F2] p-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <SmartImage
                  src={ch.avatarUrl || ''}
                  alt={ch.title}
                  fallbackType="avatar"
                  fallbackLabel={ch.title}
                  className="w-11 h-11 rounded-full object-cover shrink-0 ring-1 ring-[#DCE6F2]"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold text-[#071B3A] truncate">{ch.title}</p>
                    <a
                      href={ch.channelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#236BCE] hover:text-[#1D5BB3] shrink-0"
                      title="Open YouTube channel"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-[#5A6B82] truncate">
                    {ch.category || 'Podcasts'} · {ch.videoCount} live videos
                  </p>
                  <p className="text-[10px] text-[#7A8BA3] truncate">
                    Synced {new Date(ch.lastSyncedAt || ch.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={removingId === ch.id}
                onClick={() => void handleRemove(ch)}
                className="p-2 rounded-xl text-[#5A6B82] hover:text-rose-600 hover:bg-rose-50 disabled:opacity-50 shrink-0"
                title="Disconnect channel"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
