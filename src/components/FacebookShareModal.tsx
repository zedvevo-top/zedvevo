import React, { useState } from 'react';
import {
  X,
  Share2,
  Copy,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Download,
  Send,
  Loader2,
  Info,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { SmartImage } from './SmartImage';
import { publishToMetaFacebookPage } from '../services/downloadMetaService';

export const FacebookShareModal: React.FC = () => {
  const {
    facebookShareTarget,
    closeFacebookShare,
    metaPublicConfig,
    isAdmin,
  } = useZedvevo();

  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [adminPublishing, setAdminPublishing] = useState(false);
  const [adminPostType, setAdminPostType] = useState<'feed' | 'photo' | 'video'>('photo');
  const [adminStatus, setAdminStatus] = useState<{ ok: boolean; msg: string; link?: string } | null>(null);

  if (!facebookShareTarget) return null;

  const caption = `${facebookShareTarget.title} — ${facebookShareTarget.artistName}\n${
    facebookShareTarget.description
      ? `${facebookShareTarget.description.slice(0, 140)}\n`
      : ''
  }Stream now on Zedvevo: ${facebookShareTarget.shareUrl}`;

  const fbShareDialogUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
    facebookShareTarget.shareUrl
  )}&quote=${encodeURIComponent(`${facebookShareTarget.title} by ${facebookShareTarget.artistName} — Stream on Zedvevo`)}`;

  const artworkUrl = facebookShareTarget.ogImageUrl || facebookShareTarget.thumbnailUrl || '';

  const handleCopy = async (text: string, kind: 'caption' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    if (kind === 'caption') {
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2200);
    } else {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${facebookShareTarget.title} — ${facebookShareTarget.artistName}`,
          text: caption,
          url: facebookShareTarget.shareUrl,
        });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    await handleCopy(facebookShareTarget.shareUrl, 'link');
  };

  const handleDownloadArtwork = () => {
    if (!artworkUrl) return;
    const a = document.createElement('a');
    a.href = artworkUrl;
    a.download = `${facebookShareTarget.artistName} - ${facebookShareTarget.title} (Zedvevo Promo).jpg`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleAdminPublishToPage = async () => {
    setAdminPublishing(true);
    setAdminStatus(null);
    try {
      const absImage = artworkUrl
        ? artworkUrl.startsWith('http')
          ? artworkUrl
          : `${window.location.origin}${artworkUrl.startsWith('/') ? '' : '/'}${artworkUrl}`
        : undefined;
      const absVideo = facebookShareTarget.videoUrl
        ? facebookShareTarget.videoUrl.startsWith('http')
          ? facebookShareTarget.videoUrl
          : `${window.location.origin}${facebookShareTarget.videoUrl.startsWith('/') ? '' : '/'}${facebookShareTarget.videoUrl}`
        : undefined;

      const res = await publishToMetaFacebookPage({
        mediaId: facebookShareTarget.mediaId,
        mediaType: facebookShareTarget.mediaType,
        postType: adminPostType === 'video' && !absVideo ? 'photo' : adminPostType,
        title: facebookShareTarget.title,
        artistName: facebookShareTarget.artistName,
        caption,
        linkUrl: facebookShareTarget.shareUrl,
        imageUrl: absImage,
        videoUrl: absVideo,
      });

      setAdminStatus({
        ok: res.ok,
        msg: res.message,
        link: res.record?.facebookPermalink,
      });
    } catch (err) {
      setAdminStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Publishing request failed.',
      });
    } finally {
      setAdminPublishing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={closeFacebookShare}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#11111A] border border-white/15 text-white shadow-2xl pb-safe"
      >
        <div className="sticky top-0 z-10 bg-[#11111A]/95 backdrop-blur-xl px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#1877F2] text-white flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-extrabold truncate text-white">
                Share to Facebook
              </h3>
              <p className="text-[11px] text-zinc-400 truncate">
                Promotional kit, links &amp; Meta Graph publishing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeFacebookShare}
            aria-label="Close share sheet"
            className="min-h-[40px] min-w-[40px] rounded-full bg-[#151520] hover:bg-white/10 border border-white/10 flex items-center justify-center shrink-0 text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Promo Artwork Preview */}
          <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#0B0B12]">
            <div className="aspect-[1200/630] relative">
              <SmartImage
                src={artworkUrl}
                youtubeId={facebookShareTarget.youtubeId}
                alt={facebookShareTarget.title}
                fallbackType={facebookShareTarget.mediaType === 'video' ? 'video' : 'music'}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#05050A]/90 via-transparent to-transparent flex flex-col justify-end p-4 text-white">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#C8F900]">
                  Zedvevo · 1200×630 Promo Card
                </span>
                <p className="font-display font-extrabold text-sm sm:text-base line-clamp-1">
                  {facebookShareTarget.title}
                </p>
                <p className="text-xs text-zinc-300 truncate">{facebookShareTarget.artistName}</p>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <a
              href={fbShareDialogUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[46px] px-4 rounded-full bg-[#1877F2] hover:bg-[#1465D0] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ExternalLink className="w-4 h-4" /> Open Facebook Share
            </a>
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="min-h-[46px] px-4 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] font-extrabold text-xs inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Share2 className="w-4 h-4" /> Share to Stories / Apps
            </button>
          </div>

          {/* Promotional Kit */}
          <div className="p-3.5 rounded-2xl bg-[#151520] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-[#C8F900]" /> Promotional Media Kit
              </span>
              {artworkUrl && (
                <button
                  type="button"
                  onClick={handleDownloadArtwork}
                  className="text-[11px] font-bold text-[#C8F900] hover:underline inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" /> Save Artwork
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 bg-[#0B0B12] border border-white/15 rounded-xl p-2">
              <input
                type="text"
                readOnly
                value={facebookShareTarget.shareUrl}
                className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-white focus:outline-none px-1"
              />
              <button
                type="button"
                onClick={() => void handleCopy(facebookShareTarget.shareUrl, 'link')}
                className="min-h-[34px] px-3 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
              >
                {copiedLink ? <Check className="w-3 h-3 text-[#05050A]" /> : <Copy className="w-3 h-3" />}
                {copiedLink ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="space-y-1">
              <textarea
                readOnly
                value={caption}
                rows={3}
                className="w-full rounded-xl bg-[#0B0B12] border border-white/15 p-2.5 text-[11px] text-zinc-200 resize-none focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopy(caption, 'caption')}
                className="text-[11px] font-bold text-[#C8F900] hover:underline inline-flex items-center gap-1"
              >
                {copiedCaption ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copiedCaption ? 'Promo caption copied!' : 'Copy promotional caption'}
              </button>
            </div>
          </div>

          {/* Admin Direct Facebook Page Publishing */}
          {isAdmin && (
            <div className="p-4 rounded-2xl bg-[#D946EF]/15 border border-[#D946EF]/35 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-white">
                  Admin: Publish to Facebook Page
                </p>
                <span className={`text-[10px] font-bold ${metaPublicConfig?.connected ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {metaPublicConfig?.connected
                    ? metaPublicConfig.pageName || 'Connected'
                    : 'Not Connected'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['photo', 'feed', 'video'] as const).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setAdminPostType(pt)}
                    disabled={pt === 'video' && !facebookShareTarget.videoUrl}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold capitalize border disabled:opacity-40 ${
                      adminPostType === pt
                        ? 'bg-[#C8F900] border-[#C8F900] text-[#05050A]'
                        : 'bg-[#151520] border-white/15 text-zinc-300'
                    }`}
                  >
                    {pt === 'photo' ? 'Artwork Post' : pt === 'video' ? 'Video Post' : 'Link Post'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={adminPublishing}
                onClick={() => void handleAdminPublishToPage()}
                className="w-full min-h-[42px] rounded-full bg-[#1877F2] hover:bg-[#1465D0] disabled:opacity-50 text-white font-bold text-xs inline-flex items-center justify-center gap-2"
              >
                {adminPublishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {adminPublishing ? 'Publishing via Meta API...' : 'Publish to Connected Page'}
              </button>
              {adminStatus && (
                <div
                  className={`p-2.5 rounded-xl text-[11px] flex items-start gap-2 border ${
                    adminStatus.ok
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                  }`}
                >
                  {adminStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <p>{adminStatus.msg}</p>
                    {adminStatus.link && (
                      <a
                        href={adminStatus.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold underline inline-flex items-center gap-1"
                      >
                        View on Facebook <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Honest Licensing Note */}
          <div className="flex items-start gap-2 p-3 rounded-xl bg-[#151520] border border-white/10 text-[11px] text-zinc-400 leading-relaxed">
            <Info className="w-4 h-4 text-[#C8F900] shrink-0 mt-0.5" />
            <span>
              Adding songs directly inside Facebook’s Stories/Reels Music Library requires official Meta music licensing and distributor delivery. You can share the promotional artwork, link, and authorized video clips right away.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
