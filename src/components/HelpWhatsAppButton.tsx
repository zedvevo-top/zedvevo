import React from 'react';
import { useZedvevo } from '../context/ZedvevoContext';

const DEFAULT_WHATSAPP_SUPPORT_MESSAGE =
  'Hello Zedvevo Support, I need assistance with the Zedvevo platform.';

/**
 * Floating WhatsApp Customer Support button managed by administrators
 * under Admin Dashboard -> Branding & Theme -> WhatsApp Customer Support.
 * Uses only the live admin-configured support number (never hardcoded).
 */
export const HelpWhatsAppButton: React.FC = () => {
  const { adminSettings, currentTrack } = useZedvevo();

  const social = adminSettings.socialLinks;
  const rawNumber = (social?.whatsapp || '').trim();
  const digits = rawNumber.replace(/\D/g, '');
  const isEnabled = social?.helpEnabled !== false && digits.length >= 7;

  if (!isEnabled) return null;

  const buttonLabel = (social?.helpLabel || 'WhatsApp Support').trim() || 'WhatsApp Support';
  const prefilledMessage =
    (social?.helpMessage || '').trim() || DEFAULT_WHATSAPP_SUPPORT_MESSAGE;
  const waHref = `https://wa.me/${digits}?text=${encodeURIComponent(prefilledMessage)}`;

  // Stay cleanly above BottomNav and MusicPlayer across mobile & desktop
  const bottomOffsetClass = currentTrack
    ? 'bottom-36 sm:bottom-24'
    : 'bottom-20 sm:bottom-6';

  return (
    <div className={`fixed right-4 z-40 ${bottomOffsetClass} pb-safe`}>
      <a
        href={waHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={buttonLabel}
        title={buttonLabel}
        className="whatsapp-fab-float group relative flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#2EE676] via-[#25D366] to-[#128C7E] text-white shadow-[0_12px_28px_-6px_rgba(18,140,126,0.65),0_4px_10px_rgba(0,0,0,0.22),inset_0_1px_1px_rgba(255,255,255,0.45)] ring-2 ring-white/85 transition-transform duration-200 hover:scale-105 hover:brightness-105 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#25D366]/50"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-[#25D366]/25 blur-md -z-10 transition-opacity duration-200 group-hover:opacity-90"
        />
        <svg
          viewBox="0 0 32 32"
          aria-hidden="true"
          className="h-7 w-7 fill-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
        >
          <path d="M16.01 3.2c-7.06 0-12.8 5.74-12.8 12.8 0 2.26.59 4.47 1.71 6.42L3.1 29.06l6.81-1.78a12.76 12.76 0 0 0 6.1 1.56h.01c7.06 0 12.79-5.74 12.79-12.8 0-3.42-1.33-6.64-3.75-9.06A12.72 12.72 0 0 0 16.01 3.2Zm7.46 18.18c-.31.88-1.82 1.68-2.52 1.78-.64.1-1.46.14-2.36-.15-.55-.18-1.25-.41-2.14-.8-3.76-1.63-6.21-5.43-6.4-5.68-.18-.25-1.53-2.04-1.53-3.89 0-1.85.97-2.76 1.31-3.13.34-.37.75-.46 1-.46.25 0 .5 0 .72.01.23.01.54-.09.84.64.31.75 1.06 2.58 1.15 2.77.09.19.15.41.03.66-.12.25-.18.41-.37.63-.19.22-.39.49-.56.66-.19.19-.38.39-.16.77.22.37.98 1.62 2.11 2.63 1.45 1.29 2.67 1.69 3.04 1.88.37.19.59.16.81-.09.22-.25.93-1.08 1.18-1.46.25-.37.5-.31.84-.19.34.13 2.17 1.02 2.54 1.21.37.19.62.28.71.44.09.16.09.9-.22 1.78Z" />
        </svg>
      </a>
    </div>
  );
};
