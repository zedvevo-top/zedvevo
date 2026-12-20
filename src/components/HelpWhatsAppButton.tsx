import React, { useState } from 'react';
import { MessageCircle, X, HelpCircle, ArrowUpRight } from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';

/**
 * Floating Help button managed by administrators under Branding & Appearance Settings.
 * Opens a compact Zedvevo support sheet with a direct WhatsApp chat button.
 */
export const HelpWhatsAppButton: React.FC = () => {
  const { adminSettings, currentTrack } = useZedvevo();
  const [open, setOpen] = useState(false);

  const social = adminSettings.socialLinks;
  const rawNumber = (social?.whatsapp || '').trim();
  const digits = rawNumber.replace(/\D/g, '');
  const isEnabled = social?.helpEnabled !== false && digits.length >= 7;

  if (!isEnabled) return null;

  const appName = (adminSettings.appName || 'Zedvevo').trim();
  const buttonLabel = (social?.helpLabel || 'Help').trim() || 'Help';
  const defaultMsg = `Hi ${appName} Support, I need help with the app.`;
  const prefilledMessage = (social?.helpMessage || defaultMsg).trim() || defaultMsg;
  const waHref = `https://wa.me/${digits}?text=${encodeURIComponent(prefilledMessage)}`;

  // Lift cleanly above BottomNav and MusicPlayer when a track is active
  const bottomOffsetClass = currentTrack
    ? 'bottom-36 sm:bottom-24'
    : 'bottom-20 sm:bottom-6';

  return (
    <div className={`fixed right-4 z-40 ${bottomOffsetClass} flex flex-col items-end gap-2`}>
      {open && (
        <div
          role="dialog"
          aria-label={`${appName} Help`}
          className="w-72 rounded-2xl bg-[#071B3A] border border-[#236BCE]/40 text-white shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#102D52] border-b border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-[#236BCE] flex items-center justify-center shrink-0">
                <HelpCircle className="w-4 h-4 text-white" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold truncate">{appName} Help</p>
                <p className="text-[10px] text-blue-200/80 truncate">Direct WhatsApp Support</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close help window"
              className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <p className="text-xs text-blue-100/90 leading-relaxed">
              Need assistance with music, videos, awards, or your account? Chat with us directly on WhatsApp.
            </p>
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
            >
              <MessageCircle className="w-4 h-4 fill-current/20" />
              <span>Chat on WhatsApp</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={buttonLabel}
        className="h-12 px-4 rounded-full bg-gradient-to-r from-[#071B3A] via-[#102D52] to-[#236BCE] hover:brightness-110 text-white border border-white/20 shadow-[0_8px_24px_rgba(7,27,58,0.45)] inline-flex items-center gap-2 font-bold text-xs transition-transform active:scale-95"
      >
        {open ? (
          <X className="w-4 h-4" />
        ) : (
          <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
        )}
        <span>{open ? 'Close' : buttonLabel}</span>
      </button>
    </div>
  );
};
