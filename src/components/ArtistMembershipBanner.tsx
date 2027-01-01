import React, { useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Image as ImageIcon,
  Megaphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { ArtistMembershipRecord } from '../types';
import { claimFreeArtworkApi } from '../services/membershipService';

interface ArtistMembershipBannerProps {
  feeZmw: number;
  membership: ArtistMembershipRecord | null;
  membershipActive: boolean;
  freeArtworksRemaining: number;
  onOpenCheckout: () => void;
  onMembershipUpdated: (membership: ArtistMembershipRecord) => void;
}

export const ArtistMembershipBanner: React.FC<ArtistMembershipBannerProps> = ({
  feeZmw,
  membership,
  membershipActive,
  freeArtworksRemaining,
  onOpenCheckout,
  onMembershipUpdated,
}) => {
  const [showArtworkForm, setShowArtworkForm] = useState(false);
  const [artTitle, setArtTitle] = useState('');
  const [artType, setArtType] = useState<'single' | 'ep' | 'album' | 'video' | 'promo'>('single');
  const [artDesc, setArtDesc] = useState('');
  const [artBusy, setArtBusy] = useState(false);
  const [artMsg, setArtMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleClaimArtwork = async (e: React.FormEvent) => {
    e.preventDefault();
    setArtBusy(true);
    setArtMsg(null);
    try {
      const res = await claimFreeArtworkApi({
        title: artTitle.trim(),
        projectType: artType,
        description: artDesc.trim(),
      });
      onMembershipUpdated(res.membership);
      setArtTitle('');
      setArtDesc('');
      setArtMsg({
        type: 'ok',
        text: `Artwork request submitted! ${res.freeArtworksRemaining} free artwork(s) remaining.`,
      });
      setShowArtworkForm(false);
    } catch (err) {
      setArtMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit artwork request.',
      });
    } finally {
      setArtBusy(false);
    }
  };

  if (membershipActive && membership) {
    const expStr = new Date(membership.expiresAt).toLocaleDateString();
    return (
      <div className="rounded-2xl border border-emerald-400/35 bg-gradient-to-br from-[#11111A] via-[#151520] to-emerald-950/35 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#C8F900] text-[#05050A] flex items-center justify-center shrink-0">
              <Crown className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                1-Year Artist Membership Active <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              </p>
              <p className="text-[11px] text-zinc-400">
                Free uploads until {expStr} · Free promotion active · {freeArtworksRemaining} of {membership.freeArtworksTotal} free artworks left
              </p>
            </div>
          </div>
          {freeArtworksRemaining > 0 && (
            <button
              type="button"
              onClick={() => setShowArtworkForm((v) => !v)}
              className="px-3.5 py-2 rounded-full zed-btn-icon text-[11px] font-extrabold inline-flex items-center gap-1.5"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Claim Free Artwork ({freeArtworksRemaining} left)
            </button>
          )}
        </div>

        {artMsg && (
          <p
            className={`text-[11px] font-semibold px-3 py-2 rounded-xl border ${
              artMsg.type === 'ok'
                ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                : 'bg-rose-500/15 text-rose-200 border-rose-400/35'
            }`}
          >
            {artMsg.text}
          </p>
        )}

        {showArtworkForm && freeArtworksRemaining > 0 && (
          <form onSubmit={handleClaimArtwork} className="pt-2 border-t border-white/10 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={artTitle}
                onChange={(e) => setArtTitle(e.target.value)}
                placeholder="Project / Song title"
                className="bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <select
                value={artType}
                onChange={(e) => setArtType(e.target.value as 'single' | 'ep' | 'album' | 'video' | 'promo')}
                className="bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-semibold focus:outline-none focus:border-[#C8F900]"
              >
                <option value="single" className="bg-[#151520] text-white">Single Cover</option>
                <option value="ep" className="bg-[#151520] text-white">EP Cover</option>
                <option value="album" className="bg-[#151520] text-white">Album Cover</option>
                <option value="video" className="bg-[#151520] text-white">Video Thumbnail</option>
                <option value="promo" className="bg-[#151520] text-white">Promo Flyer</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={artDesc}
              onChange={(e) => setArtDesc(e.target.value)}
              placeholder="Colors, concept, text to include..."
              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowArtworkForm(false)}
                className="px-3 py-1.5 rounded-full text-[11px] font-bold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={artBusy}
                className="px-4 py-1.5 rounded-full zed-btn-icon disabled:opacity-60 text-[11px] font-extrabold"
              >
                {artBusy ? 'Submitting...' : 'Submit Free Artwork Request'}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl zed-discover-gradient p-4 sm:p-5 text-white shadow-md space-y-3 border border-white/15">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#C8F900]">
            <Crown className="w-3.5 h-3.5" /> Best Value · 1-Year Membership
          </p>
          <h4 className="font-display text-lg font-extrabold mt-0.5">
            K{feeZmw} <span className="text-xs font-semibold text-white/80">/ 1 year</span>
          </h4>
        </div>
        <button
          type="button"
          onClick={onOpenCheckout}
          className="zed-btn-gold font-extrabold px-4 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5 shadow-sm transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Join for K{feeZmw} / Year
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-white/90">
        <div className="rounded-xl bg-black/30 border border-white/15 px-3 py-2 flex items-center gap-2">
          <Upload className="w-3.5 h-3.5 text-[#C8F900] shrink-0" />
          <span>Free Uploads for 1 Year</span>
        </div>
        <div className="rounded-xl bg-black/30 border border-white/15 px-3 py-2 flex items-center gap-2">
          <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>Free Promotion</span>
        </div>
        <div className="rounded-xl bg-black/30 border border-white/15 px-3 py-2 flex items-center gap-2">
          <ImageIcon className="w-3.5 h-3.5 text-fuchsia-200 shrink-0" />
          <span>3 Free Project Artworks</span>
        </div>
      </div>
    </div>
  );
};
