import React, { useState } from 'react';
import {
  ExternalLink,
  Heart,
  MessageSquare,
  Share2,
  Bookmark,
  Play,
  Globe,
  X,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
} from 'lucide-react';
import type { FacebookFeedPost, FeedComment } from '../types';
import { SmartImage } from './SmartImage';
import { formatCompactMetric } from '../utils/formatMetrics';

interface FacebookPostCardProps {
  post: FacebookFeedPost;
  onShare: (post: FacebookFeedPost) => void;
  zedLikesCount?: number;
  zedCommentsCount?: number;
  isLiked?: boolean;
  isSaved?: boolean;
  isHighlighted?: boolean;
  onToggleLike?: (post: FacebookFeedPost) => void;
  onToggleSave?: (post: FacebookFeedPost) => void;
  fetchComments?: (postId: string) => Promise<FeedComment[]>;
  onAddComment?: (
    postId: string,
    content: string,
    replyTo?: { parentCommentId?: string; replyToUserName?: string; replyToUserId?: string }
  ) => Promise<void>;
  allowComments?: boolean;
  onSelectArtist?: (uid: string) => void;
  pager?: {
    current: number;
    total: number;
    pageLabel?: string;
    onPrev?: () => void;
    onNext?: () => void;
  };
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
          className="text-[#C8F900] hover:underline break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const FacebookPostCard: React.FC<FacebookPostCardProps> = ({
  post,
  onShare,
  zedLikesCount = 0,
  zedCommentsCount = 0,
  isLiked = false,
  isSaved = false,
  isHighlighted = false,
  onToggleLike,
  onToggleSave,
  fetchComments,
  onAddComment,
  allowComments = true,
  onSelectArtist,
  pager,
}) => {
  const [expandedText, setExpandedText] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [videoModalOpen, setVideoModalOpen] = useState(false);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [comments, setComments] = useState<FeedComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{
    commentId: string;
    userName: string;
    userId: string;
  } | null>(null);

  const displayName = post.customDisplayName || post.pageName;
  const permalinkHref = safeHref(post.permalinkUrl);
  const pageHref = safeHref(post.pageUrl);
  const videoEmbedHref = permalinkHref || pageHref;
  const fbVideoPluginSrc = videoEmbedHref
    ? `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(videoEmbedHref)}&show_text=false&autoplay=true`
    : '';
  const photoUrls = post.attachments
    .filter((a) => a.type === 'photo' && Boolean(safeHref(a.imageUrl)))
    .map((a) => safeHref(a.imageUrl)!)
    .filter(Boolean);
  const videoAtt = post.attachments.find((a) => a.type === 'video');
  const playableVideoUrl = safeHref(post.videoUrl || videoAtt?.videoUrl);
  const videoPoster = safeHref(post.thumbnailUrl || videoAtt?.imageUrl);
  const linkAtt = post.attachments.find((a) => a.type === 'link');
  const linkTarget = safeHref(linkAtt?.targetUrl);

  const isLongText = (post.message || '').length > 380;
  const visibleMessage =
    isLongText && !expandedText ? `${post.message.slice(0, 380).trimEnd()}…` : post.message;

  const hasReactions = typeof post.reactionsCount === 'number' && post.reactionsCount >= 0;
  const hasLikes = typeof post.likesCount === 'number' && post.likesCount >= 0;
  const fbReactionCount = hasReactions ? post.reactionsCount! : hasLikes ? post.likesCount! : null;
  const fbCommentCount = typeof post.commentsCount === 'number' && post.commentsCount >= 0 ? post.commentsCount : null;
  const fbShareCount = typeof post.sharesCount === 'number' && post.sharesCount >= 0 ? post.sharesCount : null;
  const hasAnyFbStats = fbReactionCount !== null || fbCommentCount !== null || fbShareCount !== null;

  const handleToggleComments = async () => {
    const nextOpen = !commentsOpen;
    setCommentsOpen(nextOpen);
    if (nextOpen && fetchComments) {
      setCommentsLoading(true);
      try {
        const list = await fetchComments(post.id);
        setComments(list);
      } finally {
        setCommentsLoading(false);
      }
    }
  };

  const handleSubmitComment = async () => {
    if (!onAddComment || !commentInput.trim() || commentSubmitting) return;
    setCommentSubmitting(true);
    try {
      await onAddComment(
        post.id,
        commentInput,
        replyingTo
          ? {
              parentCommentId: replyingTo.commentId,
              replyToUserName: replyingTo.userName,
              replyToUserId: replyingTo.userId,
            }
          : undefined
      );
      setCommentInput('');
      setReplyingTo(null);
      if (fetchComments) {
        const list = await fetchComments(post.id);
        setComments(list);
      }
    } finally {
      setCommentSubmitting(false);
    }
  };

  const topComments = comments.filter((c) => !c.parentCommentId);
  const repliesByParent = new Map<string, FeedComment[]>();
  comments
    .filter((c) => Boolean(c.parentCommentId))
    .forEach((reply) => {
      const pid = reply.parentCommentId!;
      repliesByParent.set(pid, [...(repliesByParent.get(pid) || []), reply]);
    });

  return (
    <>
      <article
        id={`feed-post-${post.id}`}
        className={`ios-card p-5 card-3d space-y-3.5 border transition-all ${
          isHighlighted ? 'ring-2 ring-[#C8F900] border-[#C8F900]' : 'border-white/10'
        }`}
      >
        {/* Header: Page Picture, Page Name, and subtle "Facebook Page" source label */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {post.pagePictureUrl ? (
              <SmartImage
                src={post.pagePictureUrl}
                alt={displayName}
                fallbackType="avatar"
                fallbackLabel={displayName}
                className="w-10 h-10 rounded-full object-cover shrink-0 border border-white/15"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#D946EF] to-[#9333EA] text-white font-bold flex items-center justify-center shrink-0">
                {displayName.charAt(0).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h4 className="font-bold text-sm text-white truncate">
                  {displayName}
                </h4>
              </div>
              <p
                className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1 flex-wrap"
                title={new Date(post.publishedAt).toLocaleString()}
              >
                <Globe className="w-3 h-3 text-[#C8F900] shrink-0" />
                <span>Connected Page</span>
                <span aria-hidden="true">·</span>
                <span>{formatPublishedLabel(post.publishedAt, post.publishedAtMs)}</span>
                {post.story && !post.message ? ` · ${post.story}` : ''}
              </p>
            </div>
          </div>
        </div>

        {/* Post text / caption */}
        {visibleMessage && (
          <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line break-words">
            {renderLinkedText(visibleMessage)}
            {isLongText && (
              <button
                type="button"
                onClick={() => setExpandedText((v) => !v)}
                className="ml-1.5 text-xs font-bold text-[#C8F900] hover:underline"
              >
                {expandedText ? 'Show less' : 'Read more'}
              </button>
            )}
          </div>
        )}

        {/* Story fallback text when post has no message */}
        {!post.message && post.story && (
          <p className="text-sm text-zinc-400 italic">{post.story}</p>
        )}

        {/* Video Attachment */}
        {post.mediaType === 'video' && (
          <div className="relative rounded-2xl overflow-hidden bg-[#05050A] border border-white/10">
            {playableVideoUrl ? (
              <video
                src={playableVideoUrl}
                poster={videoPoster}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[420px] object-contain bg-[#05050A]"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (fbVideoPluginSrc) setVideoModalOpen(true);
                }}
                disabled={!fbVideoPluginSrc}
                className="block w-full relative group text-left disabled:cursor-default"
                aria-label={`Play ${displayName} video in Zedvevo`}
              >
                {videoPoster ? (
                  <SmartImage
                    src={videoPoster}
                    alt={videoAtt?.title || `${displayName} video`}
                    fallbackType="banner"
                    className="w-full max-h-96 object-cover group-hover:opacity-90 transition-opacity"
                  />
                ) : (
                  <div className="w-full h-56 zed-discover-gradient flex items-center justify-center" />
                )}
                <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-2 text-white">
                  <span className="w-14 h-14 rounded-full zed-btn-icon ring-2 ring-[#FACC15]/80 shadow-lg flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Play className="w-6 h-6 fill-current ml-0.5 text-[#FDE047]" />
                  </span>
                  <span className="text-xs font-bold bg-[#0B0B12]/85 px-3.5 py-1 rounded-full border border-white/15">
                    {fbVideoPluginSrc ? 'Play Video' : 'Video Unavailable'}
                  </span>
                </div>
              </button>
            )}
          </div>
        )}

        {/* Single Photo */}
        {post.mediaType === 'photo' && photoUrls[0] && (
          <button
            type="button"
            onClick={() => setLightboxIdx(0)}
            className="block w-full rounded-2xl overflow-hidden bg-[#151520] border border-white/10 text-left"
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
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl overflow-hidden">
            {photoUrls.slice(0, 4).map((url, idx) => {
              const remaining = idx === 3 && photoUrls.length > 4 ? photoUrls.length - 4 : 0;
              return (
                <button
                  key={`${post.id}-img-${idx}`}
                  type="button"
                  onClick={() => setLightboxIdx(idx)}
                  className={`relative overflow-hidden bg-[#151520] ${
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
                    <span className="absolute inset-0 bg-black/70 text-white font-display font-extrabold text-xl flex items-center justify-center">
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
            className="block rounded-2xl overflow-hidden border border-white/10 bg-[#151520] hover:border-[#C8F900]/45 transition-colors"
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
                <p className="font-bold text-sm text-white line-clamp-2">{linkAtt.title}</p>
              )}
              {linkAtt.description && (
                <p className="text-xs text-zinc-400 line-clamp-2">{linkAtt.description}</p>
              )}
              <p className="text-[11px] font-semibold text-[#C8F900] inline-flex items-center gap-1 pt-0.5">
                Open link <ExternalLink className="w-3 h-3" />
              </p>
            </div>
          </a>
        )}

        {/* Interactive Zedvevo Community Engagement Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/10 text-xs font-semibold text-zinc-400">
          <div className="flex flex-wrap items-center gap-4 sm:gap-5">
            {onToggleLike && (
              <button
                type="button"
                onClick={() => onToggleLike(post)}
                className={`min-h-[36px] inline-flex items-center gap-1.5 transition-colors ${
                  isLiked ? 'text-[#C8F900] font-bold' : 'hover:text-[#C8F900]'
                }`}
              >
                <Heart className={`w-4 h-4 ${isLiked ? 'text-[#C8F900] fill-current' : 'text-zinc-400'}`} />
                <span className="tabular-nums">{formatCompactMetric(zedLikesCount)}</span>
              </button>
            )}

            {fetchComments && (
              <button
                type="button"
                onClick={() => void handleToggleComments()}
                className={`min-h-[36px] inline-flex items-center gap-1.5 transition-colors ${
                  commentsOpen ? 'text-white font-bold' : 'hover:text-white'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                <span className="tabular-nums">{Math.max(zedCommentsCount, comments.length)}</span>
                <span className="hidden sm:inline">Comments</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onShare(post)}
              className="min-h-[36px] inline-flex items-center gap-1.5 hover:text-[#C8F900] transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onToggleSave && (
              <button
                type="button"
                onClick={() => onToggleSave(post)}
                className={`min-h-[36px] inline-flex items-center gap-1 px-3 rounded-full transition-colors ${
                  isSaved ? 'text-[#05050A] bg-[#C8F900] font-extrabold' : 'hover:text-white'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Per-page one-post-at-a-time navigation bar */}
        {pager && pager.total > 1 && (
          <div className="flex items-center justify-between gap-2 bg-[#151520] border border-white/10 rounded-xl px-3 py-2">
            <button
              type="button"
              onClick={pager.onPrev}
              disabled={!pager.onPrev || pager.current <= 0}
              className="px-2.5 py-1 rounded-full bg-[#181826] hover:bg-white/10 disabled:opacity-40 border border-white/10 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5 text-[#C8F900]" /> Newer
            </button>
            <span className="text-[11px] font-bold text-zinc-400 tabular-nums text-center truncate">
              Post {pager.current + 1} of {pager.total}
              {pager.pageLabel ? ` · ${pager.pageLabel}` : ''}
            </span>
            <button
              type="button"
              onClick={pager.onNext}
              disabled={!pager.onNext || pager.current >= pager.total - 1}
              className="px-2.5 py-1 rounded-full bg-[#181826] hover:bg-white/10 disabled:opacity-40 border border-white/10 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
            >
              Older <ChevronRight className="w-3.5 h-3.5 text-[#C8F900]" />
            </button>
          </div>
        )}

        {/* Read-only Page stats (no outbound redirect to Facebook) */}
        {hasAnyFbStats && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 bg-[#151520] border border-white/10 rounded-xl px-3 py-1.5">
            <span>
              Page Reach:
              {fbReactionCount !== null ? ` ${formatCompactMetric(fbReactionCount)} reactions` : ''}
              {fbCommentCount !== null ? ` · ${formatCompactMetric(fbCommentCount)} comments` : ''}
              {fbShareCount !== null ? ` · ${formatCompactMetric(fbShareCount)} shares` : ''}
            </span>
          </div>
        )}

        {/* Zedvevo Comments & Nested Replies Drawer */}
        {commentsOpen && (
          <div className="pt-3 border-t border-white/10 space-y-3">
            {replyingTo && (
              <div className="flex items-center justify-between bg-[#D946EF]/15 border border-[#D946EF]/35 text-zinc-200 text-xs px-3 py-1.5 rounded-xl">
                <span>
                  Replying to <strong className="text-white">@{replyingTo.userName}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="text-[#C8F900] font-bold"
                >
                  Cancel
                </button>
              </div>
            )}

            {!allowComments ? (
              <p className="text-xs font-semibold text-amber-200 bg-amber-500/15 border border-amber-400/35 rounded-xl px-3 py-2">
                Comments are temporarily paused.
              </p>
            ) : onAddComment ? (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSubmitComment();
                    }
                  }}
                  placeholder={
                    replyingTo
                      ? `Reply to @${replyingTo.userName} on Zedvevo...`
                      : 'Comment on Zedvevo...'
                  }
                  className="flex-1 bg-[#151520] border border-white/15 rounded-full px-4 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900] min-h-[40px]"
                />
                <button
                  type="button"
                  disabled={commentSubmitting || !commentInput.trim()}
                  onClick={() => void handleSubmitComment()}
                  className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-50 text-[#05050A] text-xs font-extrabold px-4 py-2 rounded-full min-h-[40px]"
                >
                  {commentSubmitting ? 'Sending...' : replyingTo ? 'Send Reply' : 'Comment'}
                </button>
              </div>
            ) : null}

            {commentsLoading ? (
              <p className="text-xs text-zinc-400">Loading Zedvevo comments...</p>
            ) : comments.length === 0 ? (
              <p className="text-xs text-zinc-400">No Zedvevo comments yet. Be the first to comment.</p>
            ) : (
              <div className="space-y-2.5">
                {topComments.map((c) => {
                  const replies = repliesByParent.get(c.id) || [];
                  return (
                    <div key={c.id} className="space-y-1.5">
                      <div className="bg-[#151520] border border-white/10 rounded-xl px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectArtist && onSelectArtist(c.userId)}
                            className="text-xs font-bold text-white hover:text-[#C8F900]"
                          >
                            {c.userName}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyingTo({
                                commentId: c.id,
                                userName: c.userName,
                                userId: c.userId,
                              })
                            }
                            className="text-[11px] font-bold text-[#C8F900] hover:underline"
                          >
                            Reply
                          </button>
                        </div>
                        <p className="text-xs text-zinc-300 mt-0.5">{c.content}</p>
                      </div>

                      {replies.length > 0 && (
                        <div className="pl-5 space-y-1.5 border-l-2 border-white/15 ml-2">
                          {replies.map((r) => (
                            <div key={r.id} className="bg-[#151520] border border-white/10 rounded-xl px-3 py-2">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-white flex items-center gap-1">
                                  <CornerDownRight className="w-3 h-3 text-[#C8F900]" />
                                  {r.userName}
                                  {r.replyToUserName && (
                                    <span className="text-[11px] font-normal text-zinc-400">
                                      to @{r.replyToUserName}
                                    </span>
                                  )}
                                </p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplyingTo({
                                      commentId: c.id,
                                      userName: r.userName,
                                      userId: r.userId,
                                    })
                                  }
                                  className="text-[11px] font-bold text-[#C8F900] hover:underline"
                                >
                                  Reply
                                </button>
                              </div>
                              <p className="text-xs text-zinc-300 mt-0.5">{r.content}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </article>

      {/* Photo Gallery Lightbox */}
      {lightboxIdx !== null && photoUrls[lightboxIdx] && (
        <div
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex items-center justify-center p-4"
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
      {/* In-App Video Player Modal (plays inside Zedvevo, never redirects to Facebook) */}
      {videoModalOpen && fbVideoPluginSrc && (
        <div
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setVideoModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`${displayName} video player`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl bg-[#11111A] border border-white/15 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#151520] border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#C8F900] text-[#05050A] font-display font-extrabold text-sm flex items-center justify-center shrink-0">
                  Z
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-white truncate">
                    {videoAtt?.title || displayName}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate">{displayName} · In-App Player</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVideoModalOpen(false)}
                className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                aria-label="Close video player"
              >
                <X className="w-4 h-4" />
                <span>Close</span>
              </button>
            </div>

            <div className="relative w-full bg-black aspect-video max-h-[75vh] flex items-center justify-center">
              <iframe
                title={`${displayName} video`}
                src={fbVideoPluginSrc}
                className="w-full h-full border-0"
                allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share; fullscreen"
                allowFullScreen
              />
            </div>

            {post.message && (
              <div className="px-4 py-3 bg-[#11111A] border-t border-white/10 text-xs text-zinc-300 line-clamp-2">
                {post.message}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
