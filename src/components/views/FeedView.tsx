import React, { useState, useEffect, useMemo } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import {
  MessageSquare,
  Heart,
  Send,
  Image as ImageIcon,
  CheckCircle2,
  X,
  Play,
  Pause,
  Share2,
  Bookmark,
  Flag,
  UserPlus,
  UserCheck,
  RefreshCw,
  CornerDownRight,
  Globe,
  Loader2,
  ExternalLink,
  Music,
  Video,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { uploadDeviceFile } from '../../services/uploadService';
import { fetchPublicFacebookFeed } from '../../services/facebookPagesService';
import { FacebookFeedPost, FacebookPagePublicItem, FeedComment, FeedPost, MusicTrack, VideoItem } from '../../types';
import { FacebookPostCard } from '../FacebookPostCard';
import { AdSlot } from '../AdSlot';
import { SmartImage } from '../SmartImage';
import { ZedvevoWatermark } from '../ZedvevoWatermark';
import {
  formatCompactMetric,
  formatLikesMetric,
  formatViewsMetric,
} from '../../utils/formatMetrics';
import { formatReleasedAgo } from '../../utils/relativeTime';

interface FeedViewProps {
  onSelectArtist?: (uid: string) => void;
  highlightedPostId?: string | null;
  onClearHighlight?: () => void;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function getPostTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

const FB_FEED_CACHE_KEY = 'zedvevo_fb_feed_cache_v1';

interface CachedFbFeed {
  ts: number;
  posts: FacebookFeedPost[];
  pages: FacebookPagePublicItem[];
  total: number;
}

function readCachedFbFeed(): CachedFbFeed {
  if (typeof window === 'undefined') return { ts: 0, posts: [], pages: [], total: 0 };
  try {
    const raw = window.localStorage.getItem(FB_FEED_CACHE_KEY);
    if (!raw) return { ts: 0, posts: [], pages: [], total: 0 };
    const parsed = JSON.parse(raw) as Partial<CachedFbFeed>;
    if (!parsed || typeof parsed !== 'object') return { ts: 0, posts: [], pages: [], total: 0 };
    if (typeof parsed.ts === 'number' && Date.now() - parsed.ts > 6 * 60 * 60 * 1000) {
      window.localStorage.removeItem(FB_FEED_CACHE_KEY);
      return { ts: 0, posts: [], pages: [], total: 0 };
    }
    return {
      ts: Number(parsed.ts || 0),
      posts: Array.isArray(parsed.posts) ? parsed.posts : [],
      pages: Array.isArray(parsed.pages) ? parsed.pages : [],
      total: Number(parsed.total || 0),
    };
  } catch {
    return { ts: 0, posts: [], pages: [], total: 0 };
  }
}

function writeCachedFbFeed(posts: FacebookFeedPost[], pages: FacebookPagePublicItem[], total: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      FB_FEED_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), posts: posts.slice(0, 60), pages: pages.slice(0, 30), total })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export const FeedView: React.FC<FeedViewProps> = ({
  onSelectArtist,
  highlightedPostId,
  onClearHighlight,
}) => {
  const {
    feedPosts,
    likedFeedIds,
    savedPostIds,
    followedArtistIds,
    firebaseUser,
    currentProfile,
    openAuthModal,
    createFeedPost,
    likePost,
    fbEngagementByPost,
    likeFacebookPost,
    fetchFacebookPostComments,
    addFacebookPostComment,
    toggleSavePost,
    toggleFollowArtist,
    fetchPostComments,
    addPostComment,
    shareContent,
    submitContentReport,
    tracks,
    videos,
    openVideoInPlayer,
    playTrack,
    setPlayerMode,
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    seekTo,
    togglePlay,
    adminSettings,
    isAdmin,
  } = useZedvevo();

  const [newContent, setNewContent] = useState('');
  const [selectedTrackId, setSelectedTrackId] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState('');
  const [mediaCategory, setMediaCategory] = useState<'image' | 'video' | 'none'>('none');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'processing' | 'success' | 'failed'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const initialFbCache = useMemo(() => readCachedFbFeed(), []);
  const [feedFilter, setFeedFilter] = useState<'all' | 'following' | 'music' | 'media' | 'facebook' | 'saved'>('all');
  const [fbPosts, setFbPosts] = useState<FacebookFeedPost[]>(() => initialFbCache.posts);
  const [fbPages, setFbPages] = useState<FacebookPagePublicItem[]>(() => initialFbCache.pages);
  const [fbTotal, setFbTotal] = useState(() => initialFbCache.total);
  const [fbNextCursor, setFbNextCursor] = useState<number | null>(null);
  const [fbHasMore, setFbHasMore] = useState(false);
  const [fbLoading, setFbLoading] = useState(false);
  const [fbLoadingMore, setFbLoadingMore] = useState(false);
  const [fbError, setFbError] = useState('');
  const [selectedFbPageId, setSelectedFbPageId] = useState<string>('all');
  const [showFbEmbeds] = useState(true);
  const [pagePostIndexById, setPagePostIndexById] = useState<Record<string, number>>({});
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, FeedComment[]>>({});
  const [commentInput, setCommentInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<{
    postId: string;
    commentId: string;
    userName: string;
    userId: string;
  } | null>(null);

  const [reportTarget, setReportTarget] = useState<{ id: string; title: string } | null>(null);
  const [reportReason, setReportReason] = useState('Inappropriate or harmful content');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const loadFacebookFeed = async (opts?: { append?: boolean; pageId?: string; silent?: boolean }) => {
    const targetPage = opts?.pageId ?? selectedFbPageId;
    if (opts?.append) setFbLoadingMore(true);
    else if (!opts?.silent) setFbLoading(true);
    if (!opts?.silent) setFbError('');
    try {
      const data = await fetchPublicFacebookFeed({
        pageId: targetPage === 'all' ? undefined : targetPage,
        cursor: opts?.append && fbNextCursor !== null ? fbNextCursor : 0,
        limit: 30,
      });
      setFbPages(data.pages);
      setFbTotal(data.total);
      setFbNextCursor(data.nextCursor);
      setFbHasMore(data.hasMore);
      setFbPosts((prev) => {
        const sortedIncoming = [...data.posts].sort(
          (a, b) => (Number(b.publishedAtMs) || 0) - (Number(a.publishedAtMs) || 0)
        );
        const nextList = !opts?.append
          ? sortedIncoming
          : (() => {
              const seen = new Set(prev.map((p) => p.fbPostId));
              return [...prev, ...sortedIncoming.filter((p) => !seen.has(p.fbPostId))].sort(
                (a, b) => (Number(b.publishedAtMs) || 0) - (Number(a.publishedAtMs) || 0)
              );
            })();
        if (targetPage === 'all') {
          writeCachedFbFeed(nextList, data.pages, data.total);
        }
        return nextList;
      });
    } catch (err) {
      if (!opts?.silent) {
        setFbError(err instanceof Error ? err.message : 'Unable to refresh Facebook Pages feed.');
      }
    } finally {
      if (opts?.append) setFbLoadingMore(false);
      else if (!opts?.silent) setFbLoading(false);
    }
  };

  useEffect(() => {
    void loadFacebookFeed({ pageId: selectedFbPageId, silent: fbPosts.length > 0 || fbPages.length > 0 });
    const onLiveRefresh = () => {
      void loadFacebookFeed({ pageId: selectedFbPageId, silent: true });
    };
    window.addEventListener('zedvevo:data-refresh', onLiveRefresh);
    const timer = window.setInterval(() => {
      void loadFacebookFeed({ pageId: selectedFbPageId, silent: true });
    }, 60_000);
    return () => {
      window.removeEventListener('zedvevo:data-refresh', onLiveRefresh);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFbPageId]);

  const handleShareFacebookPost = async (fbPost: FacebookFeedPost) => {
    const shareTitle = `${fbPost.customDisplayName || fbPost.pageName} on Zedvevo`;
    const shareText = (fbPost.message || fbPost.story || 'Facebook Page update on Zedvevo').slice(0, 140);
    try {
      const res = await shareContent({
        type: 'post',
        id: fbPost.id,
        slug: fbPost.id,
        title: shareTitle,
        description: shareText,
        imageUrl: fbPost.thumbnailUrl || fbPost.pagePictureUrl,
        ogImageUrl: fbPost.thumbnailUrl || fbPost.pagePictureUrl,
        authorName: fbPost.customDisplayName || fbPost.pageName,
      });
      showToast(res.method === 'clipboard' ? `Post link copied: ${res.url}` : 'Post shared!');
    } catch {
      // User cancelled share
    }
  };

  useEffect(() => {
    if (!highlightedPostId) return;
    setFeedFilter('all');
    const timer = setTimeout(() => {
      const el = document.getElementById(`feed-post-${highlightedPostId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [highlightedPostId]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3500);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setUploadStatus('idle');
    if (file.type.startsWith('video/')) {
      setMediaCategory('video');
    } else if (file.type.startsWith('image/')) {
      setMediaCategory('image');
    } else {
      setErrorMsg('Please select an image (JPG, PNG, WEBP) or video (MP4, MOV, WEBM) from your device.');
      return;
    }
    setMediaFile(file);
    setMediaPreview(URL.createObjectURL(file));
    setSelectedTrackId('');
  };

  const clearMedia = () => {
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaFile(null);
    setMediaPreview('');
    setMediaCategory('none');
    setUploadProgress(0);
    setUploadStatus('idle');
  };

  const publishFeed = async () => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    if (!newContent.trim() && !mediaFile && !selectedTrackId) return;
    setErrorMsg('');
    setUploadStatus(mediaFile ? 'uploading' : 'processing');
    setUploadProgress(mediaFile ? 5 : 50);

    try {
      let mediaUrl: string | undefined;
      let mediaType: 'none' | 'image' | 'video' | 'track' = 'none';

      if (mediaFile && mediaCategory !== 'none') {
        const uploaded = await uploadDeviceFile(mediaFile, (pct) => setUploadProgress(pct));
        mediaUrl = uploaded.url;
        mediaType = mediaCategory;
      } else if (selectedTrackId) {
        mediaType = 'track';
      }

      setUploadStatus('processing');
      await createFeedPost({
        content: newContent.trim() || (selectedTrackId ? 'Listening on Zedvevo' : 'Shared media'),
        mediaUrl,
        mediaType,
        trackId: selectedTrackId || undefined,
      });

      setUploadStatus('success');
      setNewContent('');
      setSelectedTrackId('');
      clearMedia();
      showToast('Post published to Zedvevo Community.');
    } catch (err) {
      setUploadStatus('failed');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish post. You can retry without losing your text.');
    }
  };

  const handlePostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await publishFeed();
  };

  const toggleComments = async (postId: string) => {
    if (openCommentsPostId === postId) {
      setOpenCommentsPostId(null);
      return;
    }
    setOpenCommentsPostId(postId);
    const loaded = await fetchPostComments(postId);
    setCommentsByPost((prev) => ({ ...prev, [postId]: loaded }));
  };

  const handleAddComment = async (postId: string) => {
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    if (!commentInput.trim()) return;
    const replyMeta =
      replyingTo && replyingTo.postId === postId
        ? {
            parentCommentId: replyingTo.commentId,
            replyToUserName: replyingTo.userName,
            replyToUserId: replyingTo.userId,
          }
        : undefined;
    await addPostComment(postId, commentInput, replyMeta);
    setCommentInput('');
    setReplyingTo(null);
    const loaded = await fetchPostComments(postId);
    setCommentsByPost((prev) => ({ ...prev, [postId]: loaded }));
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    setReportSubmitting(true);
    try {
      await submitContentReport({
        targetType: 'post',
        targetId: reportTarget.id,
        targetTitle: reportTarget.title,
        reason: reportReason,
        details: reportDetails,
      });
      setReportTarget(null);
      setReportDetails('');
      showToast('Report submitted to Zedvevo moderation.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const filteredPosts = useMemo(() => {
    if (feedFilter === 'facebook') return [] as FeedPost[];
    if (feedFilter === 'following') {
      return feedPosts.filter((p) => followedArtistIds.has(p.userId) || p.userId === firebaseUser?.uid);
    }
    if (feedFilter === 'music') {
      return feedPosts.filter((p) => Boolean(p.trackId) || p.mediaType === 'track');
    }
    if (feedFilter === 'media') {
      return feedPosts.filter((p) => p.mediaType === 'image' || p.mediaType === 'video');
    }
    if (feedFilter === 'saved') {
      return feedPosts.filter((p) => savedPostIds.has(p.id));
    }
    return feedPosts;
  }, [feedPosts, feedFilter, followedArtistIds, firebaseUser?.uid, savedPostIds]);

  // Group synced Facebook Page posts per page (strictly newest-first) so we always show 1 post per page at a time
  const fbPostsByPage = useMemo(() => {
    const map = new Map<string, FacebookFeedPost[]>();
    const relevantFb =
      feedFilter === 'media'
        ? fbPosts.filter((fp) => fp.mediaType === 'photo' || fp.mediaType === 'gallery' || fp.mediaType === 'video')
        : feedFilter === 'saved'
          ? fbPosts.filter((fp) => savedPostIds.has(fp.id))
          : fbPosts;
    const sorted = [...relevantFb].sort(
      (a, b) => (Number(b.publishedAtMs) || getPostTimestampMs(b.publishedAt)) - (Number(a.publishedAtMs) || getPostTimestampMs(a.publishedAt))
    );
    for (const fp of sorted) {
      const bucket = map.get(fp.pageDocId) || [];
      bucket.push(fp);
      map.set(fp.pageDocId, bucket);
    }
    return map;
  }, [fbPosts, feedFilter, savedPostIds]);

  const stepPagePost = (pageDocId: string, delta: number, maxLen: number) => {
    setPagePostIndexById((prev) => {
      const current = prev[pageDocId] ?? 0;
      const next = Math.max(0, Math.min(Math.max(0, maxLen - 1), current + delta));
      return next === current ? prev : { ...prev, [pageDocId]: next };
    });
  };

  const combinedFeedItems = useMemo(() => {
    type FeedEntry =
      | { kind: 'zedvevo'; key: string; ts: number; post: FeedPost }
      | { kind: 'facebook'; key: string; ts: number; post: FacebookFeedPost; pageIdx: number; pageTotal: number }
      | { kind: 'track_release'; key: string; ts: number; track: MusicTrack }
      | { kind: 'video_release'; key: string; ts: number; video: VideoItem };

    const items: FeedEntry[] = filteredPosts.map((post) => ({
      kind: 'zedvevo',
      key: `zv_${post.id}`,
      ts: getPostTimestampMs(post.createdAt || post.updatedAt),
      post,
    }));

    const includeFb =
      feedFilter === 'all' ||
      feedFilter === 'facebook' ||
      feedFilter === 'media' ||
      feedFilter === 'saved';

    if (includeFb) {
      if (feedFilter === 'saved') {
        // Show all saved Facebook posts in Saved tab
        fbPostsByPage.forEach((list) => {
          list.forEach((fp, idx) => {
            items.push({
              kind: 'facebook',
              key: `fb_${fp.id}`,
              ts: fp.publishedAtMs || getPostTimestampMs(fp.publishedAt),
              post: fp,
              pageIdx: idx,
              pageTotal: list.length,
            });
          });
        });
      } else {
        // Strictly show ONE active post from each connected page at a time (starting with the newest real post)
        fbPostsByPage.forEach((list, pageDocId) => {
          if (list.length === 0) return;
          if (selectedFbPageId !== 'all' && pageDocId !== selectedFbPageId) return;
          const idx = Math.max(0, Math.min(list.length - 1, pagePostIndexById[pageDocId] ?? 0));
          const activePost = list[idx];
          items.push({
            kind: 'facebook',
            key: `fb_${pageDocId}_${activePost.id}`,
            ts: activePost.publishedAtMs || getPostTimestampMs(activePost.publishedAt),
            post: activePost,
            pageIdx: idx,
            pageTotal: list.length,
          });
        });
      }
    }

    // Surface real newly published Zedvevo songs & videos in native Feed cards so the feed always shows real new content
    const attachedTrackIds = new Set(feedPosts.map((p) => p.trackId).filter(Boolean));
    if (feedFilter === 'all' || feedFilter === 'music') {
      tracks
        .filter((t) => t.isPublished !== false && !attachedTrackIds.has(t.id))
        .slice(0, feedFilter === 'music' ? 12 : 6)
        .forEach((track) => {
          items.push({
            kind: 'track_release',
            key: `trk_${track.id}`,
            ts: getPostTimestampMs(track.createdAt || track.releaseDate),
            track,
          });
        });
    }
    if (feedFilter === 'all' || feedFilter === 'media') {
      videos
        .filter((v) => v.isPublished !== false)
        .slice(0, feedFilter === 'media' ? 10 : 4)
        .forEach((video) => {
          items.push({
            kind: 'video_release',
            key: `vid_${video.id}`,
            ts: getPostTimestampMs(video.createdAt || video.updatedAt),
            video,
          });
        });
    }

    items.sort((a, b) => b.ts - a.ts);
    return items;
  }, [
    filteredPosts,
    fbPostsByPage,
    pagePostIndexById,
    selectedFbPageId,
    feedFilter,
    feedPosts,
    tracks,
    videos,
  ]);

  const submitting = uploadStatus === 'uploading' || uploadStatus === 'processing';

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl md:text-3xl font-extrabold text-white flex items-center gap-2">
            <MessageSquare className="w-7 h-7 text-[#C8F900]" /> Zedvevo Community Feed
          </h2>
          <p className="text-sm text-zinc-400 mt-1">
            Share music reels, photos, and videos, follow creators, and browse connected Facebook Page updates in one feed.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadFacebookFeed({ pageId: selectedFbPageId })}
          disabled={fbLoading}
          className="self-start sm:self-auto px-3.5 py-2 rounded-full bg-[#151520] hover:bg-[#1E1E2E] border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 min-h-[38px]"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${fbLoading ? 'animate-spin' : ''}`} />
          Refresh Feed
        </button>
      </div>

      {toastMsg && (
        <div className="bg-[#C8F900]/15 border border-[#C8F900]/35 text-white rounded-2xl px-4 py-3 text-xs font-semibold flex items-center justify-between">
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg('')} className="text-[#C8F900] font-bold">
            Dismiss
          </button>
        </div>
      )}

      {highlightedPostId && (
        <div className="bg-[#181826] border border-[#D946EF]/40 text-white rounded-2xl px-4 py-3 text-xs font-semibold flex items-center justify-between">
          <span>Viewing shared post link</span>
          {onClearHighlight && (
            <button type="button" onClick={onClearHighlight} className="text-[#C8F900] hover:text-white font-bold">
              Clear
            </button>
          )}
        </div>
      )}

      {/* Create Post Box */}
      <div className="ios-card p-5">
        {adminSettings.allowFeedPosts === false && !isAdmin ? (
          <p className="text-xs font-semibold text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded-xl px-4 py-3">
            New community posts are temporarily paused.
          </p>
        ) : firebaseUser && currentProfile ? (
          <form onSubmit={handlePostSubmit} className="space-y-4">
            <div className="flex items-start gap-3">
              {currentProfile.avatarUrl ? (
                <SmartImage
                  src={currentProfile.avatarUrl}
                  alt={currentProfile.displayName}
                  fallbackType="avatar"
                  fallbackLabel={currentProfile.displayName}
                  className="w-10 h-10 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#C8F900] text-[#05050A] font-extrabold flex items-center justify-center shrink-0">
                  {currentProfile.displayName.charAt(0).toUpperCase()}
                </div>
              )}
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder={`Share a song, photo, or update, ${currentProfile.displayName}...`}
                className="w-full bg-[#151520] border border-white/15 rounded-2xl p-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#C8F900] resize-none h-24"
              />
            </div>

            {mediaPreview && (
              <div className="relative rounded-2xl overflow-hidden border border-white/15 bg-[#0B0B12]">
                {mediaCategory === 'video' ? (
                  <video src={mediaPreview} controls className="w-full max-h-64 object-contain bg-black" />
                ) : (
                  <img src={mediaPreview} alt="Device attachment" className="w-full max-h-64 object-cover" />
                )}
                <ZedvevoWatermark position="bottom-left" size="xs" />
                <button
                  type="button"
                  onClick={clearMedia}
                  aria-label="Remove media"
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/80 text-white flex items-center justify-center border border-white/15"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {(uploadStatus === 'uploading' || uploadStatus === 'processing') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-white">
                  <span>{uploadStatus === 'uploading' ? 'Uploading media...' : 'Publishing post...'}</span>
                  <span className="tabular-nums text-[#C8F900]">{uploadProgress}%</span>
                </div>
                <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                  <div className="bg-[#C8F900] h-full transition-all" style={{ width: `${uploadProgress}%` }} />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-center justify-between gap-2 bg-amber-500/15 border border-amber-400/30 rounded-xl px-3 py-2 text-xs text-amber-200">
                <span className="font-semibold">{errorMsg}</span>
                {uploadStatus === 'failed' && (
                  <button
                    type="button"
                    onClick={() => void publishFeed()}
                    className="inline-flex items-center gap-1 font-bold text-[#C8F900] underline shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" /> Retry
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer bg-[#151520] hover:bg-[#1E1E2E] text-white text-xs font-semibold px-3 py-2 rounded-xl inline-flex items-center gap-1.5 border border-white/15 min-h-[40px]">
                  <ImageIcon className="w-3.5 h-3.5 text-[#C8F900]" /> Photo / Video
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                </label>

                {tracks.length > 0 && (
                  <select
                    value={selectedTrackId}
                    onChange={(e) => {
                      setSelectedTrackId(e.target.value);
                      if (e.target.value) clearMedia();
                    }}
                    className="bg-[#151520] text-xs font-semibold text-white rounded-xl px-3 py-2 border border-white/15 focus:outline-none min-h-[40px] max-w-[200px]"
                  >
                    <option value="" className="bg-[#151520] text-white">Attach Song</option>
                    {tracks.map((t) => (
                      <option key={t.id} value={t.id} className="bg-[#151520] text-white">
                        {t.title} — {t.artistName}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || (!newContent.trim() && !mediaFile && !selectedTrackId)}
                className="zed-btn-icon disabled:opacity-50 font-extrabold px-5 py-2.5 rounded-full text-xs flex items-center gap-1.5 transition-colors min-h-[40px]"
              >
                <Send className="w-3.5 h-3.5 text-[#FDE047]" /> {submitting ? 'Publishing...' : 'Post'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs md:text-sm text-zinc-400">Sign in or create an account to share posts, photos, and videos from your device.</p>
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="zed-btn-icon font-extrabold text-xs px-4 py-2.5 rounded-full shrink-0"
            >
              Sign In
            </button>
          </div>
        )}
      </div>

      {/* Feed Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            { id: 'all', label: feedFilter === 'all' ? `All (${combinedFeedItems.length})` : 'All' },
            { id: 'facebook', label: `Facebook Pages (${fbTotal})` },
            { id: 'following', label: 'Following' },
            { id: 'music', label: 'Music Reels' },
            { id: 'media', label: 'Photos & Videos' },
            { id: 'saved', label: `Saved (${savedPostIds.size})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFeedFilter(tab.id)}
            className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors min-h-[40px] ${
              feedFilter === tab.id
                ? 'zed-btn-icon text-white'
                : 'bg-[#151520] text-zinc-300 hover:text-white border border-white/10'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Connected Facebook Page Filter Chips */}
      {fbPages.length > 0 && (feedFilter === 'facebook' || (feedFilter === 'all' && fbPages.length > 1)) && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedFbPageId('all')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1.5 border ${
              selectedFbPageId === 'all'
                ? 'zed-btn-icon text-white'
                : 'bg-[#151520] text-zinc-300 border-white/10 hover:text-white'
            }`}
          >
            <Globe className="w-3 h-3" /> All Pages ({fbPages.length})
          </button>
          {fbPages.map((pg) => (
            <button
              key={pg.id}
              type="button"
              onClick={() => {
                setSelectedFbPageId(pg.id);
                if (feedFilter !== 'facebook') setFeedFilter('facebook');
              }}
              className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1.5 border ${
                selectedFbPageId === pg.id
                  ? 'bg-[#C8F900] text-[#05050A] border-[#C8F900]'
                  : 'bg-[#151520] text-zinc-300 border-white/10 hover:text-white'
              }`}
            >
              {pg.pictureUrl && (
                <img src={pg.pictureUrl} alt={pg.displayName} className="w-4 h-4 rounded-full object-cover" />
              )}
              <span>{pg.displayName}</span>
            </button>
          ))}
        </div>
      )}

      {fbError && (
        <div className="bg-amber-500/15 border border-amber-400/30 text-amber-200 rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{fbError}</span>
          <button
            type="button"
            onClick={() => void loadFacebookFeed({ pageId: selectedFbPageId })}
            className="text-[#C8F900] font-bold underline shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <AdSlot placement="between_collections" sectionId="feed" />

      {/* Live Connected Page Timelines (rendered automatically inside Zedvevo, no preview click needed) */}
      {fbPages.length > 0 &&
        (feedFilter === 'facebook' || (feedFilter === 'all' && fbPosts.length === 0)) && (
          <div className="space-y-4">
            {fbPages
              .filter((pg) => selectedFbPageId === 'all' || pg.id === selectedFbPageId)
              .filter((pg) => !fbPostsByPage.has(pg.id))
              .map((pg) => {
                const safePageUrl = /^https?:\/\//i.test(pg.pageUrl) ? pg.pageUrl : '';
                const embedSrc = safePageUrl
                  ? `https://www.facebook.com/plugins/page.php?href=${encodeURIComponent(safePageUrl)}&tabs=timeline&width=500&height=640&small_header=true&adapt_container_width=true&hide_cover=false&show_facepile=false`
                  : '';
                return (
                  <div key={pg.id} className="ios-card p-4 card-3d border border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {pg.pictureUrl ? (
                          <SmartImage
                            src={pg.pictureUrl}
                            alt={pg.displayName}
                            fallbackType="avatar"
                            fallbackLabel={pg.displayName}
                            className="w-11 h-11 rounded-full object-cover shrink-0 border border-white/15"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#9333EA] to-[#D946EF] text-white font-bold flex items-center justify-center shrink-0 text-sm">
                            {pg.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{pg.displayName}</p>
                          <p className="text-[11px] text-zinc-400 flex items-center gap-1 flex-wrap">
                            <Globe className="w-3 h-3 text-[#C8F900] shrink-0" />
                            <span>Connected Page</span>
                            {typeof pg.followersCount === 'number' && pg.followersCount > 0 && (
                              <span>· {formatCompactMetric(pg.followersCount)} followers</span>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>

                    {showFbEmbeds && embedSrc ? (
                      <div className="rounded-2xl overflow-hidden border border-white/10 bg-[#151520] w-full flex justify-center">
                        <iframe
                          title={`${pg.displayName} Page Updates`}
                          src={embedSrc}
                          width="500"
                          height="640"
                          style={{ border: 'none', overflow: 'hidden', width: '100%', maxWidth: '500px', height: '640px' }}
                          scrolling="no"
                          frameBorder={0}
                          allowFullScreen
                          allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                        />
                      </div>
                    ) : (
                      <div className="bg-[#151520] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-400">
                        {pg.about || 'No posts yet. Check back soon for the latest updates.'}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}

      {/* Posts */}
      {combinedFeedItems.length === 0 ? (
        fbPages.length > 0 && (feedFilter === 'facebook' || feedFilter === 'all') ? null : (
          <div className="ios-card p-8 text-center space-y-3">
            <p className="text-sm font-bold text-white">
              {feedFilter === 'saved'
                ? 'No saved posts yet'
                : feedFilter === 'following'
                  ? 'No posts from accounts you follow yet'
                  : feedFilter === 'facebook'
                    ? fbLoading
                      ? 'Loading Facebook Pages posts...'
                      : 'No connected Facebook Page posts yet'
                    : 'No community posts yet'}
            </p>
            <p className="text-xs text-zinc-400">
              {feedFilter === 'saved'
                ? 'Tap Bookmark on any post to keep it in your Saved tab.'
                : feedFilter === 'facebook'
                  ? 'No posts yet. Check back soon for the latest updates.'
                  : 'Follow creators or share a post, photo, or song above.'}
            </p>
          </div>
        )
      ) : (
        <div className="space-y-4">
          {combinedFeedItems.map((entry) => {
            if (entry.kind === 'facebook') {
              const eng = fbEngagementByPost[entry.post.id];
              return (
                <FacebookPostCard
                  key={entry.key}
                  post={entry.post}
                  zedLikesCount={eng?.likesCount || 0}
                  zedCommentsCount={eng?.commentsCount || 0}
                  isLiked={likedFeedIds.has(entry.post.id)}
                  isSaved={savedPostIds.has(entry.post.id)}
                  isHighlighted={highlightedPostId === entry.post.id}
                  onToggleLike={(fp) => void likeFacebookPost(fp)}
                  onToggleSave={(fp) => void toggleSavePost(fp.id)}
                  fetchComments={fetchFacebookPostComments}
                  onAddComment={addFacebookPostComment}
                  allowComments={adminSettings.allowComments !== false || isAdmin}
                  onSelectArtist={onSelectArtist}
                  onShare={(fp) => void handleShareFacebookPost(fp)}
                  pager={
                    feedFilter !== 'saved' && entry.pageTotal > 1
                      ? {
                          current: entry.pageIdx,
                          total: entry.pageTotal,
                          pageLabel: entry.post.customDisplayName || entry.post.pageName,
                          onPrev: () => stepPagePost(entry.post.pageDocId, -1, entry.pageTotal),
                          onNext: () => stepPagePost(entry.post.pageDocId, 1, entry.pageTotal),
                        }
                      : undefined
                  }
                />
              );
            }

            if (entry.kind === 'track_release') {
              const tr = entry.track;
              const isActive = currentTrack?.id === tr.id;
              const pct = isActive && duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
              return (
                <article key={entry.key} className="ios-card p-5 card-3d space-y-3 border border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectArtist && onSelectArtist(tr.artistId)}
                      className="flex items-center gap-3 text-left min-w-0"
                    >
                      <SmartImage
                        src={tr.coverUrl}
                        alt={tr.artistName}
                        fallbackType="music"
                        className="w-10 h-10 rounded-full object-cover shrink-0 border border-white/15"
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-white hover:text-[#C8F900] truncate">{tr.artistName}</p>
                        <p className="text-[11px] text-zinc-400 flex items-center gap-1">
                          <Music className="w-3 h-3 text-[#FACC15]" /> New Music Release
                          {formatReleasedAgo(tr.createdAt, tr.releaseDate)
                            ? ` · ${formatReleasedAgo(tr.createdAt, tr.releaseDate)}`
                            : ''}
                        </p>
                      </div>
                    </button>
                  </div>

                  <div className="bg-gradient-to-br from-[#181826] via-[#1B1330] to-[#11111A] border border-white/10 text-white rounded-2xl p-3.5 space-y-2.5 shadow-md">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (isActive) {
                            if (!isPlaying) togglePlay();
                            setPlayerMode('expanded');
                          } else {
                            playTrack(tr, tracks);
                          }
                        }}
                        className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-[#05050A]"
                      >
                        <SmartImage src={tr.coverUrl} alt={tr.title} fallbackType="music" className="w-full h-full object-cover" />
                        <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                          {isActive && isPlaying ? (
                            <Pause className="w-5 h-5 text-[#C8F900] fill-current" />
                          ) : (
                            <Play className="w-5 h-5 text-[#C8F900] fill-current ml-0.5" />
                          )}
                        </span>
                      </button>
                      <div className="flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isActive) {
                              if (!isPlaying) togglePlay();
                              setPlayerMode('expanded');
                            } else {
                              playTrack(tr, tracks);
                            }
                          }}
                          className="font-bold text-sm text-white hover:text-[#C8F900] truncate block w-full text-left"
                        >
                          {tr.title}
                        </button>
                        <p className="text-xs text-zinc-300 truncate">
                          {tr.artistName}{tr.featuring ? ` ft. ${tr.featuring}` : ''} · {tr.genre}
                        </p>
                        <p className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
                          {formatViewsMetric(tr.plays)} · {formatLikesMetric(tr.likes)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await shareContent({
                              type: 'song',
                              id: tr.id,
                              slug: tr.slug,
                              title: tr.title,
                              description: `${tr.artistName} on Zedvevo`,
                              imageUrl: tr.coverUrl,
                              authorName: tr.artistName,
                              targetUserId: tr.artistId,
                            });
                            showToast(res.method === 'clipboard' ? `Song link copied: ${res.url}` : 'Song shared!');
                          } catch {
                            // cancelled
                          }
                        }}
                        aria-label="Share song"
                        className="min-w-[38px] min-h-[38px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    </div>
                    {isActive && (
                      <div className="space-y-1">
                        <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
                          <div className="h-full bg-[#C8F900]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            }

            if (entry.kind === 'video_release') {
              const vid = entry.video;
              return (
                <article key={entry.key} className="ios-card p-5 card-3d space-y-3 border border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectArtist && onSelectArtist(vid.artistId)}
                      className="flex items-center gap-3 text-left min-w-0"
                    >
                      <SmartImage
                        src={vid.thumbnailUrl}
                        alt={vid.artistName}
                        fallbackType="video"
                        className="w-10 h-10 rounded-full object-cover shrink-0 border border-white/15"
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-white hover:text-[#C8F900] truncate">{vid.artistName}</p>
                        <p className="text-[11px] text-zinc-400 flex items-center gap-1">
                          <Video className="w-3 h-3 text-[#D946EF]" /> New Video Release
                        </p>
                      </div>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => openVideoInPlayer({ kind: 'zedvevo', id: vid.id })}
                    className="block w-full text-left group rounded-2xl overflow-hidden border border-white/10 bg-[#151520]"
                  >
                    <div className="relative aspect-video w-full overflow-hidden">
                      <SmartImage
                        src={vid.thumbnailUrl}
                        alt={vid.title}
                        fallbackType="video"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                      />
                      <ZedvevoWatermark position="top-left" size="sm" />
                      <span className="absolute inset-0 bg-black/40 flex items-center justify-center">
                        <span className="w-14 h-14 rounded-full bg-[#C8F900] text-[#05050A] flex items-center justify-center shadow-lg">
                          <Play className="w-6 h-6 fill-current ml-0.5" />
                        </span>
                      </span>
                    </div>
                    <div className="p-3.5 bg-[#151520]">
                      <p className="font-bold text-sm text-white line-clamp-2">{vid.title}</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                        {formatViewsMetric(vid.views)} · {formatLikesMetric(vid.likes)}
                      </p>
                    </div>
                  </button>
                </article>
              );
            }

            const post = entry.post;
            const attachedTrack = tracks.find((t) => t.id === post.trackId);
            const comments = commentsByPost[post.id] || [];
            const liked = likedFeedIds.has(post.id);
            const saved = savedPostIds.has(post.id);
            const isFollowingAuthor = followedArtistIds.has(post.userId);
            const isOwnPost = firebaseUser?.uid === post.userId;
            const isTrackActive = attachedTrack ? currentTrack?.id === attachedTrack.id : false;
            const trackProgressPct =
              isTrackActive && duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

            const topComments = comments.filter((c) => !c.parentCommentId);
            const repliesByParent = new Map<string, FeedComment[]>();
            comments
              .filter((c) => Boolean(c.parentCommentId))
              .forEach((reply) => {
                const pid = reply.parentCommentId!;
                repliesByParent.set(pid, [...(repliesByParent.get(pid) || []), reply]);
              });

            return (
              <div
                id={`feed-post-${post.id}`}
                key={post.id}
                className={`ios-card p-5 card-3d space-y-3.5 transition-all ${
                  highlightedPostId === post.id ? 'ring-2 ring-[#C8F900]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectArtist && onSelectArtist(post.userId)}
                    className="flex items-center gap-3 text-left min-w-0"
                  >
                    {post.userAvatar ? (
                      <SmartImage
                        src={post.userAvatar}
                        alt={post.userName}
                        fallbackType="avatar"
                        fallbackLabel={post.userName}
                        className="w-10 h-10 rounded-full object-cover shrink-0 border border-white/15"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#C8F900] text-[#05050A] font-extrabold flex items-center justify-center shrink-0">
                        {post.userName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-white hover:text-[#C8F900] flex items-center gap-1 truncate">
                        <span className="truncate">{post.userName}</span>
                        {(['artist', 'creator', 'label', 'influencer'].includes(post.userRole)) && (
                          <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />
                        )}
                      </h4>
                      {post.isSponsored && (
                        <p className="text-[11px] text-zinc-400">Sponsored</p>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isOwnPost && (
                      <button
                        type="button"
                        onClick={() => void toggleFollowArtist(post.userId)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1 transition-colors min-h-[36px] ${
                          isFollowingAuthor
                            ? 'bg-[#181826] text-white border border-white/15 hover:bg-[#232336]'
                            : 'bg-[#C8F900] text-[#05050A] hover:bg-[#D4FF26]'
                        }`}
                      >
                        {isFollowingAuthor ? (
                          <>
                            <UserCheck className="w-3.5 h-3.5" /> Unfollow
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-3.5 h-3.5" /> Follow
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          id: post.id,
                          title: `${post.userName}: ${post.content.slice(0, 60)}`,
                        })
                      }
                      aria-label="Report post"
                      title="Report post"
                      className="min-w-[36px] min-h-[36px] rounded-xl text-zinc-400 hover:text-amber-300 hover:bg-white/10 flex items-center justify-center"
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {post.content && (
                  <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line">{post.content}</p>
                )}

                {post.mediaUrl && post.mediaType === 'image' && (
                  <div className="relative rounded-2xl overflow-hidden bg-[#151520]">
                    <SmartImage src={post.mediaUrl} alt="Post attachment" fallbackType="banner" className="w-full max-h-96 object-cover" />
                    <ZedvevoWatermark position="top-right" size="sm" />
                  </div>
                )}

                {post.mediaUrl && post.mediaType === 'video' && (
                  <div className="relative rounded-2xl overflow-hidden bg-black">
                    <video src={post.mediaUrl} controls playsInline className="w-full max-h-96 object-contain" />
                    <ZedvevoWatermark position="top-left" size="sm" />
                  </div>
                )}

                {/* Inline Feed Music Player (synced with global MusicPlayer) */}
                {attachedTrack && (
                  <div className="bg-gradient-to-br from-[#181826] via-[#1B1330] to-[#11111A] border border-white/10 text-white rounded-2xl p-3.5 space-y-2.5 shadow-md">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (isTrackActive) {
                            if (!isPlaying) togglePlay();
                            setPlayerMode('expanded');
                          } else {
                            playTrack(attachedTrack, tracks);
                          }
                        }}
                        className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 bg-[#05050A]"
                      >
                        <SmartImage
                          src={attachedTrack.coverUrl}
                          alt={attachedTrack.title}
                          fallbackType="music"
                          className="w-full h-full object-cover"
                        />
                        <ZedvevoWatermark position="bottom-left" size="xs" />
                        <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                          {isTrackActive && isPlaying ? (
                            <Pause className="w-5 h-5 text-[#C8F900] fill-current" />
                          ) : (
                            <Play className="w-5 h-5 text-[#C8F900] fill-current ml-0.5" />
                          )}
                        </span>
                      </button>

                      <div className="flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isTrackActive) {
                              if (!isPlaying) togglePlay();
                              setPlayerMode('expanded');
                            } else {
                              playTrack(attachedTrack, tracks);
                            }
                          }}
                          className="font-bold text-sm text-white hover:text-[#C8F900] truncate block w-full text-left"
                        >
                          {attachedTrack.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectArtist && onSelectArtist(attachedTrack.artistId)}
                          className="text-xs text-zinc-300 hover:underline truncate block text-left"
                        >
                          {attachedTrack.artistName} · {attachedTrack.genre}
                        </button>
                        <p className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
                          {formatViewsMetric(attachedTrack.plays)} · {formatLikesMetric(attachedTrack.likes)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await shareContent({
                              type: 'song',
                              id: attachedTrack.id,
                              slug: attachedTrack.slug,
                              title: attachedTrack.title,
                              description: `${attachedTrack.artistName} on Zedvevo`,
                              imageUrl: attachedTrack.coverUrl,
                              authorName: attachedTrack.artistName,
                              targetUserId: attachedTrack.artistId,
                            });
                            showToast(res.method === 'clipboard' ? `Song link copied: ${res.url}` : 'Song shared!');
                          } catch {
                            // user cancelled share
                          }
                        }}
                        aria-label="Share song"
                        className="min-w-[38px] min-h-[38px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    </div>

                    {isTrackActive && (
                      <div className="space-y-1">
                        <div
                          role="slider"
                          aria-label="Track playback progress"
                          aria-valuemin={0}
                          aria-valuemax={duration || 100}
                          aria-valuenow={currentTime}
                          tabIndex={0}
                          onClick={(e) => {
                            if (!duration) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                            seekTo(pct * duration);
                          }}
                          className="w-full h-2 bg-white/15 rounded-full overflow-hidden cursor-pointer"
                        >
                          <div className="h-full bg-[#C8F900]" style={{ width: `${trackProgressPct}%` }} />
                        </div>
                        <div className="flex justify-between text-[10px] text-zinc-400 tabular-nums">
                          <span>{formatClock(currentTime)}</span>
                          <span>{formatClock(duration) || attachedTrack.duration}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Engagement Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs font-semibold text-zinc-400">
                  <div className="flex items-center gap-4 sm:gap-6">
                    <button
                      type="button"
                      onClick={() => void likePost(post.id)}
                      className={`min-h-[36px] flex items-center gap-1.5 transition-colors ${
                        liked ? 'text-[#C8F900] font-bold' : 'hover:text-white'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${liked ? 'text-[#C8F900] fill-current' : 'text-zinc-400'}`} />
                      <span className="tabular-nums">{formatCompactMetric(post.likes)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleComments(post.id)}
                      className="min-h-[36px] flex items-center gap-1.5 hover:text-white transition-colors"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span className="tabular-nums">{post.commentsCount}</span>
                      <span className="hidden sm:inline">Comments</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await shareContent({
                            type: 'post',
                            id: post.id,
                            slug: post.slug,
                            title: `${post.userName} on Zedvevo`,
                            description: post.content.slice(0, 140),
                            imageUrl: post.mediaType === 'image' ? post.mediaUrl : attachedTrack?.coverUrl || post.userAvatar,
                            authorName: post.userName,
                            targetUserId: post.userId,
                          });
                          showToast(res.method === 'clipboard' ? `Post link copied: ${res.url}` : 'Post shared!');
                        } catch {
                          // ignore cancel
                        }
                      }}
                      className="min-h-[36px] flex items-center gap-1.5 hover:text-[#C8F900] transition-colors"
                    >
                      <Share2 className="w-4 h-4" />
                      <span className="tabular-nums">{post.reposts || 0}</span>
                      <span className="hidden sm:inline">Share</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleSavePost(post.id)}
                    className={`min-h-[36px] flex items-center gap-1 px-2.5 rounded-xl transition-colors ${
                      saved ? 'text-[#C8F900] bg-[#C8F900]/15 font-bold' : 'hover:text-white'
                    }`}
                  >
                    <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                    <span>{saved ? 'Saved' : 'Save'}</span>
                  </button>
                </div>

                {/* Comments & Nested Replies */}
                {openCommentsPostId === post.id && (
                  <div className="pt-3 border-t border-white/10 space-y-3">
                    {replyingTo && replyingTo.postId === post.id && (
                      <div className="flex items-center justify-between bg-[#151520] border border-white/10 text-zinc-200 text-xs px-3 py-1.5 rounded-xl">
                        <span>
                          Replying to <strong>@{replyingTo.userName}</strong>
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
                    {adminSettings.allowComments === false && !isAdmin ? (
                      <p className="text-xs font-semibold text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded-xl px-3 py-2">
                        Comments are temporarily paused.
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={commentInput}
                          onChange={(e) => setCommentInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddComment(post.id);
                            }
                          }}
                          placeholder={
                            replyingTo && replyingTo.postId === post.id
                              ? `Reply to @${replyingTo.userName}...`
                              : 'Write a comment...'
                          }
                          className="flex-1 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#C8F900] min-h-[40px]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddComment(post.id)}
                          className="zed-btn-gold text-xs font-extrabold px-4 py-2 rounded-xl min-h-[40px]"
                        >
                          {replyingTo && replyingTo.postId === post.id ? 'Send Reply' : 'Comment'}
                        </button>
                      </div>
                    )}
                    {comments.length === 0 ? (
                      <p className="text-xs text-zinc-400">No comments yet. Start the conversation.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {topComments.map((c) => {
                          const replies = repliesByParent.get(c.id) || [];
                          return (
                            <div key={c.id} className="space-y-1.5">
                              <div className="bg-[#151520] border border-white/5 rounded-xl px-3 py-2">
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
                                        postId: post.id,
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
                                    <div key={r.id} className="bg-[#151520] border border-white/5 rounded-xl px-3 py-2">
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
                                              postId: post.id,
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
              </div>
            );
          })}

          {/* Pagination for older Facebook Page posts */}
          {fbHasMore && (feedFilter === 'all' || feedFilter === 'facebook' || feedFilter === 'media') && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={fbLoadingMore}
                onClick={() => void loadFacebookFeed({ append: true, pageId: selectedFbPageId })}
                className="px-6 py-3 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold inline-flex items-center gap-2 shadow-md min-h-[44px]"
              >
                {fbLoadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                {fbLoadingMore ? 'Loading older Facebook posts...' : 'Load More Facebook Posts'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Report Post Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSubmitReport} className="ios-sheet max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-white flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-400" /> Report Post
              </h3>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="text-xs font-bold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
            <p className="text-xs text-zinc-400 line-clamp-2">{reportTarget.title}</p>
            <div>
              <label className="text-xs font-bold text-zinc-200 block mb-1">Reason</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="Inappropriate or harmful content" className="bg-[#151520] text-white">Inappropriate or harmful content</option>
                <option value="Copyright infringement" className="bg-[#151520] text-white">Copyright infringement</option>
                <option value="Spam or misleading link" className="bg-[#151520] text-white">Spam or misleading link</option>
                <option value="Harassment or hate speech" className="bg-[#151520] text-white">Harassment or hate speech</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-zinc-200 block mb-1">Additional details (optional)</label>
              <textarea
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                rows={3}
                placeholder="Describe the issue..."
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
              />
            </div>
            <button
              type="submit"
              disabled={reportSubmitting}
              className="w-full zed-btn-gold font-extrabold py-2.5 rounded-full text-xs"
            >
              {reportSubmitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
