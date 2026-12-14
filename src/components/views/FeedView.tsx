import React, { useState } from 'react';
import {
  MessageSquare,
  Heart,
  Send,
  Image as ImageIcon,
  CheckCircle2,
  X,
  Play,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { uploadDeviceFile } from '../../services/uploadService';
import { FeedComment } from '../../types';
import { AdSlot } from '../AdSlot';

interface FeedViewProps {
  onSelectArtist?: (uid: string) => void;
}

export const FeedView: React.FC<FeedViewProps> = ({ onSelectArtist }) => {
  const {
    feedPosts,
    likedFeedIds,
    firebaseUser,
    currentProfile,
    openAuthModal,
    createFeedPost,
    likePost,
    fetchPostComments,
    addPostComment,
    tracks,
    playTrack,
  } = useZedvevo();

  const [newContent, setNewContent] = useState('');
  const [selectedTrackId, setSelectedTrackId] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState('');
  const [mediaCategory, setMediaCategory] = useState<'image' | 'video' | 'none'>('none');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, FeedComment[]>>({});
  const [commentInput, setCommentInput] = useState('');

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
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
  };

  const handlePostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    if (!newContent.trim()) return;
    setErrorMsg('');
    setSubmitting(true);

    try {
      let mediaUrl: string | undefined;
      let mediaType: 'none' | 'image' | 'video' | 'track' = 'none';

      if (mediaFile && mediaCategory !== 'none') {
        const uploaded = await uploadDeviceFile(mediaFile, setUploadProgress);
        mediaUrl = uploaded.url;
        mediaType = mediaCategory;
      } else if (selectedTrackId) {
        mediaType = 'track';
      }

      await createFeedPost({
        content: newContent,
        mediaUrl,
        mediaType,
        trackId: selectedTrackId || undefined,
      });

      setNewContent('');
      setSelectedTrackId('');
      clearMedia();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish post.');
    } finally {
      setSubmitting(false);
    }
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
    await addPostComment(postId, commentInput);
    setCommentInput('');
    const loaded = await fetchPostComments(postId);
    setCommentsByPost((prev) => ({ ...prev, [postId]: loaded }));
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div>
        <h2 className="font-display text-2xl md:text-3xl font-extrabold text-[#071B3A] flex items-center gap-2">
          <MessageSquare className="w-7 h-7 text-[#236BCE]" /> Zedvevo Community Feed
        </h2>
        <p className="text-sm text-[#5A6B82] mt-1">
          Share updates, upload photos or short videos from your device, and connect with artists and creators.
        </p>
      </div>

      {/* Create Post Box */}
      <div className="ios-card p-5">
        {firebaseUser && currentProfile ? (
          <form onSubmit={handlePostSubmit} className="space-y-4">
            <div className="flex items-start gap-3">
              {currentProfile.avatarUrl ? (
                <img
                  src={currentProfile.avatarUrl}
                  alt={currentProfile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#071B3A] text-white font-bold flex items-center justify-center shrink-0">
                  {currentProfile.displayName.charAt(0).toUpperCase()}
                </div>
              )}
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder={`Share an update, ${currentProfile.displayName}...`}
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3 text-sm text-[#142238] focus:outline-none focus:ring-2 focus:ring-[#236BCE] resize-none h-24"
              />
            </div>

            {mediaPreview && (
              <div className="relative rounded-2xl overflow-hidden border border-[#DCE6F2] bg-[#071B3A]/5">
                {mediaCategory === 'video' ? (
                  <video src={mediaPreview} controls className="w-full max-h-64 object-contain bg-[#071B3A]" />
                ) : (
                  <img src={mediaPreview} alt="Device attachment" className="w-full max-h-64 object-cover" />
                )}
                <button
                  type="button"
                  onClick={clearMedia}
                  aria-label="Remove media"
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-[#071B3A]/80 text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {submitting && uploadProgress > 0 && uploadProgress < 100 && (
              <div className="w-full bg-[#DCE6F2] rounded-full h-1.5 overflow-hidden">
                <div className="bg-[#236BCE] h-full transition-all" style={{ width: `${uploadProgress}%` }} />
              </div>
            )}

            {errorMsg && <p className="text-xs font-semibold text-amber-700">{errorMsg}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCE6F2]">
              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer bg-[#F5F7FA] hover:bg-[#EDF3FC] text-[#071B3A] text-xs font-semibold px-3 py-2 rounded-xl inline-flex items-center gap-1.5 border border-[#DCE6F2]">
                  <ImageIcon className="w-3.5 h-3.5 text-[#236BCE]" /> Photo / Video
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
                    className="bg-[#F5F7FA] text-xs font-semibold text-[#071B3A] rounded-xl px-3 py-2 border border-[#DCE6F2] focus:outline-none"
                  >
                    <option value="">Attach Song</option>
                    {tracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} — {t.artistName}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || !newContent.trim()}
                className="bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-50 text-white font-bold px-5 py-2 rounded-xl text-xs flex items-center gap-1.5 transition-colors"
              >
                <Send className="w-3.5 h-3.5" /> {submitting ? 'Publishing...' : 'Post'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs md:text-sm text-[#5A6B82]">Sign in or create an account to share posts, photos, and videos from your device.</p>
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold text-xs px-4 py-2 rounded-xl shrink-0"
            >
              Sign In
            </button>
          </div>
        )}
      </div>

      <AdSlot placement="between_collections" sectionId="feed" />

      {/* Posts */}
      {feedPosts.length === 0 ? (
        <div className="ios-card p-8 text-center space-y-1">
          <p className="text-sm font-bold text-[#071B3A]">No community posts yet</p>
          <p className="text-xs text-[#5A6B82]">Be the first to share a post or upload a photo/video from your device.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {feedPosts.map((post) => {
            const attachedTrack = tracks.find((t) => t.id === post.trackId);
            const comments = commentsByPost[post.id] || [];
            const liked = likedFeedIds.has(post.id);

            return (
              <div key={post.id} className="ios-card p-5 card-3d space-y-3.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onSelectArtist && onSelectArtist(post.userId)}
                    className="flex items-center gap-3 text-left"
                  >
                    {post.userAvatar ? (
                      <img
                        src={post.userAvatar}
                        alt={post.userName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#071B3A] text-white font-bold flex items-center justify-center">
                        {post.userName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <h4 className="font-bold text-sm text-[#071B3A] hover:text-[#236BCE] flex items-center gap-1">
                        {post.userName}
                        {(post.userRole === 'artist' || post.userRole === 'creator') && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#236BCE]" />
                        )}
                      </h4>
                      <p className="text-[11px] text-[#5A6B82] capitalize">{post.userRole}</p>
                    </div>
                  </button>
                  {post.isSponsored && <span className="text-[11px] font-bold text-[#236BCE]">Sponsored</span>}
                </div>

                <p className="text-sm text-[#142238] leading-relaxed whitespace-pre-line">{post.content}</p>

                {post.mediaUrl && post.mediaType === 'image' && (
                  <div className="rounded-2xl overflow-hidden bg-[#F5F7FA]">
                    <img src={post.mediaUrl} alt="Post attachment" referrerPolicy="no-referrer" className="w-full max-h-96 object-cover" />
                  </div>
                )}

                {post.mediaUrl && post.mediaType === 'video' && (
                  <div className="rounded-2xl overflow-hidden bg-[#071B3A]">
                    <video src={post.mediaUrl} controls playsInline className="w-full max-h-96 object-contain" />
                  </div>
                )}

                {attachedTrack && (
                  <button
                    type="button"
                    onClick={() => playTrack(attachedTrack, tracks)}
                    className="w-full text-left bg-[#F5F7FA] hover:bg-[#EDF3FC] border border-[#DCE6F2] rounded-2xl p-3 flex items-center gap-3 transition-colors"
                  >
                    <img
                      src={attachedTrack.coverUrl}
                      alt={attachedTrack.title}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover"
                    />
                    <div className="flex-1 min-w-0">
                      <h5 className="font-bold text-xs text-[#071B3A] truncate">{attachedTrack.title}</h5>
                      <p className="text-[11px] text-[#5A6B82] truncate">
                        {attachedTrack.artistName} · {attachedTrack.genre}
                      </p>
                    </div>
                    <Play className="w-5 h-5 text-[#236BCE] shrink-0 fill-current" />
                  </button>
                )}

                <div className="flex items-center gap-6 pt-2 border-t border-[#DCE6F2] text-xs font-semibold text-[#5A6B82]">
                  <button
                    type="button"
                    onClick={() => void likePost(post.id)}
                    className={`flex items-center gap-1.5 transition-colors ${
                      liked ? 'text-[#236BCE] font-bold' : 'hover:text-[#236BCE]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 text-[#236BCE] ${liked ? 'fill-current' : ''}`} />
                    <span className="tabular-nums">{post.likes}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleComments(post.id)}
                    className="flex items-center gap-1.5 hover:text-[#071B3A] transition-colors"
                  >
                    <MessageSquare className="w-4 h-4" /> <span className="tabular-nums">{post.commentsCount}</span> Comments
                  </button>
                </div>

                {openCommentsPostId === post.id && (
                  <div className="pt-3 border-t border-[#DCE6F2] space-y-3">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={commentInput}
                        onChange={(e) => setCommentInput(e.target.value)}
                        placeholder="Write a comment..."
                        className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddComment(post.id)}
                        className="bg-[#071B3A] text-white text-xs font-bold px-4 py-2 rounded-xl"
                      >
                        Reply
                      </button>
                    </div>
                    {comments.length === 0 ? (
                      <p className="text-xs text-[#5A6B82]">No comments yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {comments.map((c) => (
                          <div key={c.id} className="bg-[#F5F7FA] rounded-xl px-3 py-2">
                            <p className="text-xs font-bold text-[#071B3A]">{c.userName}</p>
                            <p className="text-xs text-[#5A6B82] mt-0.5">{c.content}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
