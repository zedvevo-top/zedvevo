import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Crown,
  Image as ImageIcon,
  Megaphone,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import type { AccountRole, ArtistMembershipRecord } from '../../types';
import {
  adminUpdateMembershipApi,
  fetchAllMembershipsAdminApi,
} from '../../services/membershipService';
import {
  fetchAdminPushStatsApi,
  getActivePushSubscription,
  getNotificationPermission,
  isPushSupported,
  sendAdminTestPushApi,
  subscribeToPushNotifications,
  syncPushSubscriptionIfGranted,
  triggerPushEventApi,
  unsubscribeFromPushNotifications,
  type PushStatsResponse,
} from '../../services/pushService';

interface DirectoryEntry {
  uid: string;
  displayName: string;
  email: string;
  role: AccountRole;
}

interface AdminMembershipAndPushSectionProps {
  users: DirectoryEntry[];
  onSetUserRole: (uid: string, role: AccountRole) => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onMembershipsLoaded?: (memberships: ArtistMembershipRecord[]) => void;
}

export const AdminMembershipAndPushSection: React.FC<AdminMembershipAndPushSectionProps> = ({
  users,
  onSetUserRole,
  onNotify,
  onMembershipsLoaded,
}) => {
  const [pushStats, setPushStats] = useState<PushStatsResponse | null>(null);
  const [adminSubActive, setAdminSubActive] = useState<boolean>(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastUrl, setBroadcastUrl] = useState('/');
  const [broadcastTopic, setBroadcastTopic] = useState<'content' | 'admin'>('content');
  const [broadcastBusy, setBroadcastBusy] = useState(false);

  const [memberships, setMemberships] = useState<ArtistMembershipRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [grantUid, setGrantUid] = useState('');
  const [grantBusy, setGrantBusy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [stats, memList, activeSub] = await Promise.all([
        fetchAdminPushStatsApi().catch(() => null),
        fetchAllMembershipsAdminApi().catch(() => []),
        getActivePushSubscription().catch(() => null),
      ]);
      if (stats) setPushStats(stats);
      setMemberships(memList);
      onMembershipsLoaded?.(memList);
      const perm = getNotificationPermission();
      const storedAdminFlag = (() => {
        try {
          return typeof window !== 'undefined' && window.localStorage.getItem('zedvevo_push_admin') === '1';
        } catch {
          return false;
        }
      })();
      const actuallySubscribed = Boolean(activeSub && perm === 'granted' && (storedAdminFlag || (stats?.adminDevices ?? 0) > 0));
      setAdminSubActive(actuallySubscribed);
      if (perm === 'granted' && storedAdminFlag && stats && stats.adminDevices === 0) {
        const synced = await syncPushSubscriptionIfGranted('admin');
        if (synced) {
          const refreshed = await fetchAdminPushStatsApi().catch(() => null);
          if (refreshed) setPushStats(refreshed);
          setAdminSubActive(true);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleToggleAdminPush = async () => {
    setPushBusy(true);
    try {
      if (adminSubActive) {
        await unsubscribeFromPushNotifications('admin');
        setAdminSubActive(false);
        onNotify('success', 'Admin push alerts turned off on this device.');
      } else {
        const res = await subscribeToPushNotifications('admin');
        if (res.ok) {
          setAdminSubActive(true);
          onNotify('success', 'Admin push alerts enabled! You will receive live device notifications for registrations & payments.');
        } else {
          onNotify('error', res.error || 'Could not enable admin push alerts.');
        }
      }
      await loadAll();
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async (topic: 'admin' | 'content') => {
    setPushBusy(true);
    try {
      const res = await sendAdminTestPushApi(topic);
      const targetCount = res.targetDevices ?? res.sent + res.failed;
      if (targetCount === 0) {
        onNotify(
          'error',
          topic === 'admin'
            ? 'No admin devices are registered yet. Click "Enable Admin Alerts on This Device" first, then test again.'
            : 'No visitor/user devices have enabled notifications yet. Allow notifications in the browser prompt first.'
        );
      } else if (res.sent > 0) {
        onNotify(
          'success',
          `Test ${topic === 'admin' ? 'admin' : 'visitor'} push sent to ${res.sent} device(s)${res.failed ? ` (${res.failed} failed)` : ''}.`
        );
      } else {
        onNotify(
          'error',
          `Push delivery failed on ${res.failed} device(s)${res.pruned ? ` (${res.pruned} expired cleared)` : ''}. Re-enable notifications on this device.`
        );
      }
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Test push failed.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) return;
    setBroadcastBusy(true);
    try {
      const ok = await triggerPushEventApi({
        category: 'broadcast',
        topic: broadcastTopic,
        title: broadcastTitle.trim(),
        body: broadcastBody.trim(),
        url: broadcastUrl.startsWith('/') ? broadcastUrl : '/',
      });
      if (!ok) throw new Error('Broadcast could not be sent.');
      setBroadcastTitle('');
      setBroadcastBody('');
      onNotify('success', `Push broadcast sent to ${broadcastTopic === 'admin' ? 'Admin devices' : 'All visitors & users'}!`);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to send broadcast.');
    } finally {
      setBroadcastBusy(false);
    }
  };

  const handleGrantMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantUid) return;
    const user = users.find((u) => u.uid === grantUid);
    if (!user) return;
    setGrantBusy(true);
    try {
      await adminUpdateMembershipApi(user.uid, {
        status: 'active',
        email: user.email,
        displayName: user.displayName,
        extendDays: 365,
        freeUploadsEnabled: true,
        freePromotionEnabled: true,
        freeArtworksTotal: 3,
      });
      if (user.role === 'listener') {
        await onSetUserRole(user.uid, 'artist').catch(() => {});
      }
      setGrantUid('');
      onNotify('success', `Granted 1-Year Membership (Free Uploads, Promo, 3 Artworks) to ${user.displayName}.`);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not grant membership.');
    } finally {
      setGrantBusy(false);
    }
  };

  const handleMembershipAction = async (
    uid: string,
    patch: Parameters<typeof adminUpdateMembershipApi>[1],
    label: string
  ) => {
    try {
      await adminUpdateMembershipApi(uid, patch);
      onNotify('success', label);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update membership.');
    }
  };

  const permState = getNotificationPermission();

  return (
    <div className="space-y-6">
      {/* Real-Time Push Notifications Card */}
      <div className="ios-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#C8F900]" /> Real-Time Device Push Notifications
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              WhatsApp-style alerts sent straight to the device notification panel even when outside the app. Admins receive registrations &amp; payments; visitors/users receive new songs, videos &amp; nominees.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pushBusy || !isPushSupported()}
              onClick={() => void handleToggleAdminPush()}
              className={`px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                adminSubActive
                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/30'
                  : 'zed-btn-gold'
              } disabled:opacity-60`}
            >
              {adminSubActive ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              {adminSubActive ? 'Admin Alerts: ON' : 'Enable Admin Alerts on This Device'}
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="px-3 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-2xl bg-[#151520] border border-white/10 p-3">
            <p className="text-zinc-400 font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#C8F900]" /> Admin Devices
            </p>
            <p className="font-display font-extrabold text-xl text-white mt-1 tabular-nums">
              {pushStats?.adminDevices ?? 0}
            </p>
          </div>
          <div className="rounded-2xl bg-[#151520] border border-white/10 p-3">
            <p className="text-zinc-400 font-semibold flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-emerald-400" /> Visitor / User Devices
            </p>
            <p className="font-display font-extrabold text-xl text-white mt-1 tabular-nums">
              {pushStats?.contentDevices ?? 0}
            </p>
          </div>
          <div className="rounded-2xl bg-[#151520] border border-white/10 p-3">
            <p className="text-zinc-400 font-semibold flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-[#C8F900]" /> This Browser
            </p>
            <p className="font-bold text-sm text-white mt-1.5 capitalize">
              {permState === 'granted' ? 'Allowed' : permState === 'denied' ? 'Blocked' : permState}
            </p>
          </div>
          <div className="rounded-2xl bg-[#151520] border border-white/10 p-3 flex flex-col justify-between gap-1.5">
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleTestPush('admin')}
              className="w-full py-1.5 rounded-lg bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-[11px] font-extrabold"
            >
              Test Admin Alert
            </button>
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleTestPush('content')}
              className="w-full py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-bold"
            >
              Test Visitor Alert
            </button>
          </div>
        </div>

        {/* Broadcast Custom Push Alert */}
        <form onSubmit={handleBroadcast} className="rounded-2xl bg-[#0B0B12] border border-white/10 p-4 space-y-3">
          <h4 className="text-xs font-extrabold text-white flex items-center gap-1.5">
            <Megaphone className="w-3.5 h-3.5 text-[#C8F900]" /> Send Real-Time Push Broadcast
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
              placeholder="Alert title (e.g. New Release Out Now!)"
              className="sm:col-span-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
            <select
              value={broadcastTopic}
              onChange={(e) => setBroadcastTopic(e.target.value as 'content' | 'admin')}
              className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
            >
              <option value="content" className="bg-[#151520] text-white">All Visitors &amp; Users</option>
              <option value="admin" className="bg-[#151520] text-white">Admins Only</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={broadcastBody}
              onChange={(e) => setBroadcastBody(e.target.value)}
              placeholder="Message shown on device notification panel..."
              className="sm:col-span-2 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
            <input
              type="text"
              value={broadcastUrl}
              onChange={(e) => setBroadcastUrl(e.target.value)}
              placeholder="/music or /awards"
              className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>
          <button
            type="submit"
            disabled={broadcastBusy}
            className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold px-5 py-2 rounded-full text-xs inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            {broadcastBusy ? 'Sending...' : 'Send Push Notification'}
          </button>
        </form>

        {/* Recent Alert History */}
        {pushStats && pushStats.recentAlerts.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Recent Alerts</p>
            <div className="divide-y divide-white/10 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-[#0B0B12]">
              {pushStats.recentAlerts.slice(0, 12).map((a) => (
                <div key={a.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-white flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                          a.topic === 'admin'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-[#C8F900]/15 text-[#C8F900]'
                        }`}
                      >
                        {a.topic}
                      </span>
                      <span className="truncate">{a.title}</span>
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">{a.body}</p>
                  </div>
                  <div className="text-right shrink-0 text-[10px] text-zinc-400">
                    <p className="font-bold text-emerald-400">{a.sentCount} sent</p>
                    <p>{new Date(a.createdAt).toLocaleTimeString()}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 1-Year Artist Memberships Management Card */}
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <Crown className="w-4 h-4 text-[#C8F900]" /> 1-Year Artist Memberships (K250 Plan)
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Grant, extend, or revoke 1-year Artist Memberships (Free Uploads, Free Promotion, 3 Free Artworks) and manage artwork requests.
            </p>
          </div>
        </div>

        <form onSubmit={handleGrantMembership} className="flex flex-wrap items-center gap-2.5">
          <select
            value={grantUid}
            onChange={(e) => setGrantUid(e.target.value)}
            required
            className="flex-1 min-w-[220px] bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
          >
            <option value="" className="bg-[#151520] text-white">Select artist or user to grant 1-Year Membership...</option>
            {users.map((u) => (
              <option key={u.uid} value={u.uid} className="bg-[#151520] text-white">
                {u.displayName} ({u.role}) {u.email ? `· ${u.email}` : ''}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={grantBusy || !grantUid}
            className="px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Crown className="w-3.5 h-3.5" />
            {grantBusy ? 'Granting...' : 'Grant +1 Year'}
          </button>
        </form>

        {memberships.length === 0 ? (
          <p className="text-xs text-zinc-400 py-4 text-center">
            No 1-year memberships yet. Paid K250 memberships and admin grants appear here automatically.
          </p>
        ) : (
          <div className="divide-y divide-white/10">
            {memberships.map((m) => {
              const isActive = m.status === 'active' && Date.parse(m.expiresAt) > Date.now();
              const remaining = Math.max(0, m.freeArtworksTotal - m.freeArtworksUsed);
              return (
                <div key={m.userId} className="py-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white flex items-center gap-1.5">
                        <span>{m.displayName}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            isActive
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                          }`}
                        >
                          {isActive ? 'Active' : m.status}
                        </span>
                      </p>
                      <p className="text-xs text-zinc-400">
                        {m.email} · Expires {new Date(m.expiresAt).toLocaleDateString()} · Free Artworks: {remaining}/{m.freeArtworksTotal} left · Promo: {m.freePromotionEnabled ? 'ON' : 'OFF'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void handleMembershipAction(
                            m.userId,
                            { status: 'active', extendDays: 365, freeUploadsEnabled: true },
                            `Extended ${m.displayName} membership by 1 year.`
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#C8F900]/15 hover:bg-[#C8F900]/25 border border-[#C8F900]/30 text-[#C8F900] text-[11px] font-bold"
                      >
                        +1 Year
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleMembershipAction(
                            m.userId,
                            { freePromotionEnabled: !m.freePromotionEnabled },
                            `Updated Free Promotion for ${m.displayName}.`
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-zinc-200 text-[11px] font-bold"
                      >
                        Promo: {m.freePromotionEnabled ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleMembershipAction(
                            m.userId,
                            { freeArtworksTotal: m.freeArtworksTotal + 1 },
                            `Added +1 free artwork credit for ${m.displayName}.`
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-zinc-200 text-[11px] font-bold"
                      >
                        +1 Artwork
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleMembershipAction(
                            m.userId,
                            { status: isActive ? 'revoked' : 'active', freeUploadsEnabled: !isActive },
                            isActive ? `Revoked membership for ${m.displayName}.` : `Reactivated membership for ${m.displayName}.`
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          isActive
                            ? 'bg-rose-500/15 border border-rose-400/30 text-rose-300'
                            : 'bg-emerald-500/15 border border-emerald-400/30 text-emerald-300'
                        }`}
                      >
                        {isActive ? 'Revoke' : 'Reactivate'}
                      </button>
                    </div>
                  </div>

                  {m.artworkRequests && m.artworkRequests.length > 0 && (
                    <div className="pl-3 border-l-2 border-white/15 space-y-1.5">
                      {m.artworkRequests.map((req) => (
                        <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#151520] border border-white/10 rounded-lg px-2.5 py-1.5">
                          <span className="inline-flex items-center gap-1.5 text-white font-semibold">
                            <ImageIcon className="w-3 h-3 text-[#C8F900]" />
                            {req.title} ({req.projectType}) — <span className="text-zinc-400 font-normal">{req.description}</span>
                          </span>
                          <select
                            value={req.status}
                            onChange={(e) =>
                              void handleMembershipAction(
                                m.userId,
                                {
                                  artworkRequestId: req.id,
                                  artworkStatus: e.target.value as 'pending' | 'in_progress' | 'completed',
                                },
                                `Updated artwork status for "${req.title}".`
                              )
                            }
                            className="bg-[#0B0B12] border border-white/15 rounded-lg px-2 py-0.5 text-[10px] font-bold text-white"
                          >
                            <option value="pending" className="bg-[#151520] text-white">Pending</option>
                            <option value="in_progress" className="bg-[#151520] text-white">In Progress</option>
                            <option value="completed" className="bg-[#151520] text-white">Completed</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[11px] text-zinc-400 flex items-center gap-1.5 pt-2 border-t border-white/10">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          Manage user roles (Listener, Artist, Creator, Record Label, Influencer) and Admin access directly in the directory above &amp; below.
        </p>
      </div>
    </div>
  );
};
