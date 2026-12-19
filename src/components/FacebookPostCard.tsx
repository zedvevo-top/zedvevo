import React, { useState } from 'react';
import {
  ExternalLink,
  Heart,
  MessageSquare,
  Share2,
  Play,
  Globe,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { FacebookFeedPost } from '../types';
import { SmartImage } from './SmartImage';
import { formatCompactMetric } from '../utils/formatMetrics';

interface FacebookPostCardProps {
  post: FacebookFeedPost;
  onShare: (post: FacebookFeedPost) => void;
}

function formatPublishedLabel(iso: string, ms: number): string {
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec >= 0 && diffSec < 60) return 'Just now';
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec >= 86400 && diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function safeHref(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Safely renders URLs inside post text as clickable links using React JSX elements
 * (never dangerouslySetInnerHTML).
 */
function renderLinkedText(text: string): React.ReactNode {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, i) => {
    if (urlRegex.test(part)) {
      urlRegex.lastIndex = 0;
      const href = safeHref(part);
      if (!href) return <React.Fragment key={i}>{part}</React.Fragment>;
      return (
        <a
          key={i}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#236BCE] hover:underline break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const FacebookPostCard: React.FC<FacebookPostCardProps> = ({ post, onShare }) => {
  const [expandedText, setExpandedText] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const displayName = post.customDisplayName || post.pageName;
  const permalinkHref = safeHref(post.permalinkUrl);
  const pageHref = safeHref(post.pageUrl);
  const photoUrls = post.attachments
    .filter((a) => a.type === 'photo' && Boolean(safeHref(a.imageUrl)))
    .map((a) => safeHref(a.imageUrl)!)
    .filter(Boolean);
  const videoAtt = post.attachments.find((a) => a.type === 'video');
  const playableVideoUrl = safeHref(post.videoUrl || videoAtt?.videoUrl);
  const videoPoster = safeHref(post.thumbnailUrl || videoAtt?.imageUrl);
  const linkAtt = post.attachments.find((a) => a.type === 'link');
  const linkTarget = safeHref(linkAtt?.targetUrl) || permalinkHref;

  const isLongText = (post.message || '').length > 380;
  const visibleMessage =
    isLongText && !expandedText ? `${post.message.slice(0, 380).trimEnd()}…` : post.message;

  const hasReactions = typeof post.reactionsCount === 'number' && post.reactionsCount >= 0;
  const hasLikes = typeof post.likesCount === 'number' && post.likesCount >= 0;
  const primaryLikeCount = hasReactions ? post.reactionsCount! : hasLikes ? post.likesCount! : null;
  const hasComments = typeof post.commentsCount === 'number' && post.commentsCount >= 0;
  const hasShares = typeof post.sharesCount === 'number' && post.sharesCount >= 0;

  return (
    <>
      <article className="ios-card p-5 card-3d space-y-3.5 border border-[#236BCE]/15">
        {/* Header: Page Picture, Page Name, and subtle "Facebook Page" source label (no fake verified badge) */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {post.pagePictureUrl ? (
              <SmartImage
                src={post.pagePictureUrl}
                alt={displayName}
                fallbackType="avatar"
                fallbackLabel={displayName}
                className="w-10 h-10 rounded-full object-cover shrink-0 border border-[#DCE6F2]"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#071B3A] to-[#236BCE] text-white font-bold flex items-center justify-center shrink-0">
                {displayName.charAt(0).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {pageHref ? (
                  <a
                    href={pageHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-sm text-[#071B3A] hover:text-[#236BCE] truncate max-w-[200px] sm:max-w-[280px]"
                  >
                    {displayName}
                  </a>
                ) : (
                  <h4 className="font-bold text-sm text-[#071B3A] truncate max-w-[200px] sm:max-w-[280px]">
                    {displayName}
                  </h4>
                )}
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EDF3FC] border border-[#236BCE]/25 text-[#236BCE] text-[10px] font-bold shrink-0">
                  <Globe className="w-2.5 h-2.5" />
                  Facebook Page
                </span>
              </div>
              <p
                className="text-[11px] text-[#5A6B82] mt-0.5"
                title={new Date(post.publishedAt).toLocaleString()}
              >
                {formatPublishedLabel(post.publishedAt, post.publishedAtMs)}
                {post.story && !post.message ? ` · ${post.story}` : ''}
              </p>
            </div>
          </div>

          {permalinkHref && (
            <a
              href={permalinkHref}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-xl bg-[#F5F7FA] hover:bg-[#EDF3FC] border border-[#DCE6F2] text-[#071B3A] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 min-h-[34px]"
              aria-label="View original post on Facebook"
            >
              <span className="hidden sm:inline">Original</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#236BCE]" />
            </a>
          )}
        </div>

        {/* Post text / caption */}
        {visibleMessage && (
          <div className="text-sm text-[#142238] leading-relaxed whitespace-pre-line break-words">
            {renderLinkedText(visibleMessage)}
            {isLongText && (
              <button
                type="button"
                onClick={() => setExpandedText((v) => !v)}
                className="ml-1.5 text-xs font-bold text-[#236BCE] hover:underline"
              >
                {expandedText ? 'Show less' : 'Read more'}
              </button>
            )}
          </div>
        )}

        {/* Story fallback text when post has no message */}
        {!post.message && post.story && (
          <p className="text-sm text-[#5A6B82] italic">{post.story}</p>
        )}

        {/* Video Attachment */}
        {post.mediaType === 'video' && (
          <div className="relative rounded-2xl overflow-hidden bg-[#071B3A] border border-[#DCE6F2]">
            {playableVideoUrl ? (
              <video
                src={playableVideoUrl}
                poster={videoPoster}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[420px] object-contain bg-[#071B3A]"
              />
            ) : (
              <a
                href={permalinkHref || pageHref || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="block relative group"
              >
                {videoPoster ? (
                  <SmartImage
                    src={videoPoster}
                    alt={videoAtt?.title || `${displayName} video`}
                    fallbackType="banner"
                    className="w-full max-h-96 object-cover group-hover:opacity-90 transition-opacity"
                  />
                ) : (
                  <div className="w-full h-56 bg-gradient-to-br from-[#071B3A] to-[#102D52] flex items-center justify-center" />
                )}
                <div className="absolute inset-0 bg-[#071B3A]/45 flex flex-col items-center justify-center gap-2 text-white">
                  <span className="w-14 h-14 rounded-full bg-[#236BCE] shadow-lg flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  </span>
                  <span className="text-xs font-bold bg-[#071B3A]/75 px-3 py-1 rounded-full">
                    Watch video on Facebook
                  </span>
                </div>
              </a>
            )}
          </div>
        )}

        {/* Single Photo */}
        {post.mediaType === 'photo' && photoUrls[0] && (
          <button
            type="button"
            onClick={() => setLightboxIdx(0)}
            className="block w-full rounded-2xl overflow-hidden bg-[#F5F7FA] border border-[#DCE6F2] text-left"
          >
            <SmartImage
              src={photoUrls[0]}
              alt={post.message ? post.message.slice(0, 80) : `${displayName} photo`}
              fallbackType="banner"
              className="w-full max-h-[460px] object-cover hover:scale-[1.01] transition-transform"
            />
          </button>
        )}

        {/* Multi-Photo Gallery */}
        {post.mediaType === 'gallery' && photoUrls.length > 1 && (
          <div
            className={`grid gap-1.5 rounded-2xl overflow-hidden ${
              photoUrls.length === 2 ? 'grid-cols-2' : 'grid-cols-2'
            }`}
          >
            {photoUrls.slice(0, 4).map((url, idx) => {
              const remaining = idx === 3 && photoUrls.length > 4 ? photoUrls.length - 4 : 0;
              return (
                <button
                  key={`${post.id}-img-${idx}`}
                  type="button"
                  onClick={() => setLightboxIdx(idx)}
                  className={`relative overflow-hidden bg-[#F5F7FA] ${
                    photoUrls.length === 3 && idx === 0 ? 'col-span-2 aspect-[16/9]' : 'aspect-square'
                  }`}
                >
                  <SmartImage
                    src={url}
                    alt={`${displayName} photo ${idx + 1}`}
                    fallbackType="banner"
                    className="w-full h-full object-cover hover:scale-[1.02] transition-transform"
                  />
                  {remaining > 0 && (
                    <span className="absolute inset-0 bg-[#071B3A]/65 text-white font-display font-extrabold text-xl flex items-center justify-center">
                      +{remaining}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Link Attachment Card */}
        {post.mediaType === 'link' && linkAtt && linkTarget && (
          <a
            href={linkTarget}
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-2xl overflow-hidden border border-[#DCE6F2] bg-gradient-to-br from-[#F5F7FA] to-[#EDF3FC] hover:border-[#236BCE]/50 transition-colors"
          >
            {safeHref(linkAtt.imageUrl) && (
              <SmartImage
                src={safeHref(linkAtt.imageUrl)!}
                alt={linkAtt.title || 'Shared link'}
                fallbackType="banner"
                className="w-full max-h-64 object-cover"
              />
            )}
            <div className="p-3.5 space-y-1">
              {linkAtt.title && (
                <p className="font-bold text-sm text-[#071B3A] line-clamp-2">{linkAtt.title}</p>
              )}
              {linkAtt.description && (
                <p className="text-xs text-[#5A6B82] line-clamp-2">{linkAtt.description}</p>
              )}
              <p className="text-[11px] font-semibold text-[#236BCE] inline-flex items-center gap-1 pt-0.5">
                Open link <ExternalLink className="w-3 h-3" />
              </p>
            </div>
          </a>
        )}

        {/* Engagement Footer (only displays metrics permitted & returned by Meta API) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#DCE6F2] text-xs font-semibold text-[#5A6B82]">
          <div className="flex flex-wrap items-center gap-4 sm:gap-5">
            {primaryLikeCount !== null && (
              <span className="inline-flex items-center gap-1.5 text-[#071B3A]">
                <Heart className="w-4 h-4 text-[#236BCE]" />
                <span className="tabular-nums">{formatCompactMetric(primaryLikeCount)}</span>
              </span>
            )}
            {hasComments && (
              <span className="inline-flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-[#5A6B82]" />
                <span className="tabular-nums">{formatCompactMetric(post.commentsCount!)}</span>
                <span className="hidden sm:inline">Comments</span>
              </span>
            )}
            {hasShares && (
              <span className="inline-flex items-center gap-1.5">
                <span className="tabular-nums">{formatCompactMetric(post.sharesCount!)}</span>
                <span>Shares</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => onShare(post)}
              className="min-h-[34px] inline-flex items-center gap-1.5 hover:text-[#236BCE] transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
          </div>

          {permalinkHref && (
            <a
              href={permalinkHref}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#236BCE] hover:text-[#071B3A] font-bold inline-flex items-center gap-1 min-h-[34px]"
            >
              View on Facebook <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </article>

      {/* Photo Gallery Lightbox */}
      {lightboxIdx !== null && photoUrls[lightboxIdx] && (
        <div
          className="fixed inset-0 z-50 bg-[#071B3A]/92 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxIdx(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxIdx(null)}
            aria-label="Close photo viewer"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>

          {photoUrls.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx((idx) => (idx === null ? 0 : (idx - 1 + photoUrls.length) % photoUrls.length));
              }}
              aria-label="Previous photo"
              className="absolute left-3 sm:left-6 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          <img
            src={photoUrls[lightboxIdx]}
            alt={`${displayName} photo ${lightboxIdx + 1}`}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl"
          />

          {photoUrls.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx((idx) => (idx === null ? 0 : (idx + 1) % photoUrls.length));
              }}
              aria-label="Next photo"
              className="absolute right-3 sm:right-6 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
        </div>
      )}
    </>
  );
};
