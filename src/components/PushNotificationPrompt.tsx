import React, { useEffect, useState } from 'react';
import { Bell, BellOff, X } from 'lucide-react';
import {
  getNotificationPermission,
  isPushSupported,
  subscribeToPushNotifications,
  syncPushSubscriptionIfGranted,
} from '../services/pushService';

const DISMISS_KEY = 'zedvevo_push_banner_dismissed_at';
const DISMISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;

export const PushNotificationPrompt: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!isPushSupported()) return;
    const perm = getNotificationPermission();
    if (perm === 'granted') {
      void syncPushSubscriptionIfGranted('content');
      return;
    }
    if (perm !== 'default') return;
    try {
      const subscribed = window.localStorage.getItem('zedvevo_push_content') === '1';
      if (subscribed) return;
      const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
      if (dismissedAt && Date.now() - dismissedAt < DISMISS_TTL_MS) return;
    } catch {
      // Show prompt normally if localStorage unavailable
    }
    const timer = window.setTimeout(() => setVisible(true), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore
    }
    setVisible(false);
  };

  const handleEnable = async () => {
    setBusy(true);
    setFeedback('');
    const res = await subscribeToPushNotifications('content');
    setBusy(false);
    if (res.ok) {
      setFeedback('Alerts enabled! You will receive new songs, videos & nominees on this device.');
      window.setTimeout(() => setVisible(false), 1800);
    } else {
      setFeedback(res.error || 'Could not enable notifications.');
    }
  };

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 left-4 sm:left-auto sm:w-96 z-50 bg-[#11111A] text-white rounded-2xl shadow-2xl border border-white/15 p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#C8F900] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5 text-[#05050A]" />
          </div>
          <div className="min-w-0">
            <p className="font-display font-extrabold text-sm leading-tight text-white">
              Get Zedvevo Alerts
            </p>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              Receive real-time device notifications for new songs, videos &amp; award nominees—even when you are outside the app.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss notification prompt"
          className="text-zinc-400 hover:text-white p-1 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl bg-[#151520] border border-white/10 px-3 py-2 text-[11px] font-semibold text-white flex items-center gap-2">
          {feedback.startsWith('Alerts enabled') ? (
            <Bell className="w-3.5 h-3.5 text-[#C8F900] shrink-0" />
          ) : (
            <BellOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          )}
          <span>{feedback}</span>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleDismiss}
          className="px-3 py-2 rounded-full text-xs font-bold text-zinc-400 hover:text-white"
        >
          Not Now
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleEnable()}
          className="px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold transition-colors"
        >
          {busy ? 'Enabling...' : 'Enable Notifications'}
        </button>
      </div>
    </div>
  );
};
