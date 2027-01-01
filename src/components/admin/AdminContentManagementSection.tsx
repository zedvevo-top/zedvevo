import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Disc3,
  Eye,
  FileAudio,
  History,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Music2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import type { ContentVersionSnapshot, MusicTrack, SocialLinks, ThumbnailVariants } from '../../types';
import { deferResetFileInput, uploadDeviceFile } from '../../services/uploadService';
import { resolveTrackArtwork } from '../../utils/mediaMetadata';
import { broadcastLiveDataSync, purgeStaleBrowserCaches } from '../../utils/refreshHelper';

interface Props {
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type EditorMode = 'songs' | 'artists' | 'history';
type PreviewMode = 'mobile' | 'desktop' | 'thumbnails' | 'share';

interface CropState {
  zoom: number;
  offsetX: number; // -100 to 100
  offsetY: number; // -100 to 100
}

interface SongDraft {
  title: string;
  artistId: string;
  artistName: string;
  featuring: string;
  producer: string;
  album: string;
  genre: string;
  releaseDate: string;
  description: string;
  lyrics: string;
  coverUrl: string;
  ogImageUrl: string;
  mobileThumbnailUrl: string;
  thumbnailVariants?: ThumbnailVariants;
  audioUrl: string;
  originalAudioUrl: string;
  brandedAudioUrl: string;
  duration: string;
  durationSec: number;
  isPublished: boolean;
  downloadPermitted: boolean;
  featured: boolean;
  editorsPick: boolean;
  exclusive: boolean;
}

interface ArtistRecord {
  uid: string;
  displayName: string;
  username: string;
  role: string;
  avatarUrl: string;
  coverUrl: string;
  bio: string;
  genre: string;
  country: string;
  city: string;
  location: string;
  contactEmail: string;
  contactPhone: string;
  socialLinks: SocialLinks;
  verified: boolean;
  featured: boolean;
  followersCount: number;
  tracksCount: number;
}

interface ArtistDraft {
  displayName: string;
  username: string;
  avatarUrl: string;
  coverUrl: string;
  bio: string;
  genre: string;
  country: string;
  city: string;
  location: string;
  contactEmail: string;
  contactPhone: string;
  socialLinks: SocialLinks;
  verified: boolean;
  featured: boolean;
}

const VERSION_STORAGE_KEY = 'zedvevo_admin_content_versions_v1';
const ALLOWED_AUDIO_EXTENSIONS = ['.mp3', '.mpga', '.mp2', '.wav', '.wave', '.bwf', '.m4a', '.aac', '.ogg', '.flac'];
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_AUDIO_BYTES = 200 * 1024 * 1024;
const DEFAULT_CROP: CropState = { zoom: 1, offsetX: 0, offsetY: 0 };

function loadVersionHistory(): ContentVersionSnapshot[] {
  try {
    const raw = localStorage.getItem(VERSION_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveVersionHistory(items: ContentVersionSnapshot[]) {
  try {
    localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignore quota issues
  }
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.round(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function extractFilename(url: string | undefined): string {
  if (!url) return 'No audio file';
  try {
    const parsed = new URL(url, window.location.origin);
    const last = parsed.pathname.split('/').filter(Boolean).pop() || 'audio-file';
    return decodeURIComponent(last).slice(0, 80);
  } catch {
    return url.split('/').pop()?.split('?')[0]?.slice(0, 80) || 'audio-file';
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode selected image.'));
    img.src = src;
  });
}

async function renderCroppedBlob(
  src: string,
  targetW: number,
  targetH: number,
  crop: CropState,
  mimeType: 'image/jpeg' | 'image/webp' = 'image/jpeg',
  quality = 0.9
): Promise<Blob> {
  const img = await loadImageElement(src);
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable in this browser.');

  const natW = img.naturalWidth || targetW;
  const natH = img.naturalHeight || targetH;
  const targetRatio = targetW / targetH;
  const natRatio = natW / natH;

  let baseW = natW;
  let baseH = natH;
  if (natRatio > targetRatio) {
    baseW = natH * targetRatio;
  } else {
    baseH = natW / targetRatio;
  }

  const safeZoom = Math.max(1, Math.min(3, crop.zoom));
  const cropW = baseW / safeZoom;
  const cropH = baseH / safeZoom;
  const maxShiftX = Math.max(0, (natW - cropW) / 2);
  const maxShiftY = Math.max(0, (natH - cropH) / 2);

  const centerX = natW / 2 + (crop.offsetX / 100) * maxShiftX;
  const centerY = natH / 2 + (crop.offsetY / 100) * maxShiftY;
  const sx = Math.max(0, Math.min(natW - cropW, centerX - cropW / 2));
  const sy = Math.max(0, Math.min(natH - cropH, centerY - cropH / 2));

  ctx.fillStyle = '#05050A';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, targetW, targetH);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export cropped image.'));
      },
      mimeType,
      quality
    );
  });
}

function getSafeImageUrl(url?: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/') || trimmed.startsWith('blob:') || trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  return '';
}

function buildSongDraft(track: MusicTrack): SongDraft {
  const art = resolveTrackArtwork(track);
  return {
    title: track.title || '',
    artistId: track.artistId || '',
    artistName: track.artistName || '',
    featuring: track.featuring || '',
    producer: track.producer || '',
    album: track.album || '',
    genre: track.genre || 'Zed Beats',
    releaseDate: track.releaseDate || new Date().toISOString().slice(0, 10),
    description: track.description || '',
    lyrics: track.lyrics || '',
    coverUrl: art.cover1000 || track.coverUrl || '',
    ogImageUrl: track.ogImageUrl || art.og1200 || '',
    mobileThumbnailUrl: track.mobileThumbnailUrl || art.mobile480 || '',
    thumbnailVariants: track.thumbnailVariants,
    audioUrl: track.audioUrl || '',
    originalAudioUrl: track.originalAudioUrl || track.audioUrl || '',
    brandedAudioUrl: track.brandedAudioUrl || '',
    duration: track.duration || '0:00',
    durationSec: track.durationSec || 0,
    isPublished: track.isPublished !== false,
    downloadPermitted: track.downloadPermitted !== false,
    featured: Boolean(track.featured),
    editorsPick: Boolean(track.editorsPick),
    exclusive: Boolean(track.exclusive),
  };
}

function buildArtistDraft(artist: ArtistRecord): ArtistDraft {
  return {
    displayName: artist.displayName || '',
    username: artist.username || '',
    avatarUrl: artist.avatarUrl || '',
    coverUrl: artist.coverUrl || '',
    bio: artist.bio || '',
    genre: artist.genre || '',
    country: artist.country || '',
    city: artist.city || '',
    location: artist.location || '',
    contactEmail: artist.contactEmail || '',
    contactPhone: artist.contactPhone || '',
    socialLinks: { ...(artist.socialLinks || {}) },
    verified: Boolean(artist.verified),
    featured: Boolean(artist.featured),
  };
}

const ImageWithFallback: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  label?: string;
  style?: React.CSSProperties;
}> = ({ src, alt, className = 'w-full h-full object-cover', label = 'No image', style }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const safe = getSafeImageUrl(src);
  if (!safe || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#0B0B12] text-zinc-400 text-xs font-semibold gap-1 p-2 text-center">
        <ImageIcon className="w-5 h-5 text-[#C8F900]" />
        <span>{label}</span>
      </div>
    );
  }
  return <img src={safe} alt={alt} className={className} style={style} onError={() => setFailed(true)} />;
};

export const AdminContentManagementSection: React.FC<Props> = ({ onSuccess, onError }) => {
  const {
    allTracksAdmin,
    tracks,
    profiles,
    artistProfiles,
    allUsers,
    albums,
    videos,
    firebaseUser,
    adminUpdateSongFull,
    adminUpdateArtistProfile,
    adminCreateArtistProfile,
    adminDeleteArtistProfile,
  } = useZedvevo();

  const [mode, setMode] = useState<EditorMode>('songs');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'hidden' | 'featured'>('all');
  const [previewMode, setPreviewMode] = useState<PreviewMode>('mobile');
  const [showPreviewPanel, setShowPreviewPanel] = useState(true);
  const [versions, setVersions] = useState<ContentVersionSnapshot[]>(() => loadVersionHistory());
  const [saving, setSaving] = useState(false);
  const [inlineFeedback, setInlineFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Song editor state
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [songDraft, setSongDraft] = useState<SongDraft | null>(null);
  const [songArtworkFile, setSongArtworkFile] = useState<File | null>(null);
  const [songArtworkPreviewUrl, setSongArtworkPreviewUrl] = useState<string>('');
  const [songCrop, setSongCrop] = useState<CropState>(DEFAULT_CROP);
  const [artworkUploading, setArtworkUploading] = useState(false);
  const [artworkProgress, setArtworkProgress] = useState(0);

  const [audioFileSize, setAudioFileSize] = useState<number | null>(null);
  const [audioProbeDuration, setAudioProbeDuration] = useState<number | null>(null);
  const [audioUploading, setAudioUploading] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [replacementAudioName, setReplacementAudioName] = useState<string>('');

  // Artist editor state
  const [selectedArtistUid, setSelectedArtistUid] = useState<string | null>(null);
  const [artistDraft, setArtistDraft] = useState<ArtistDraft | null>(null);
  const [artistAvatarFile, setArtistAvatarFile] = useState<File | null>(null);
  const [artistAvatarPreviewUrl, setArtistAvatarPreviewUrl] = useState<string>('');
  const [artistAvatarCrop, setArtistAvatarCrop] = useState<CropState>(DEFAULT_CROP);
  const [artistCoverFile, setArtistCoverFile] = useState<File | null>(null);
  const [artistCoverPreviewUrl, setArtistCoverPreviewUrl] = useState<string>('');
  const [artistCoverCrop, setArtistCoverCrop] = useState<CropState>(DEFAULT_CROP);
  const [artistMediaUploading, setArtistMediaUploading] = useState<'avatar' | 'cover' | null>(null);
  const [artistMediaProgress, setArtistMediaProgress] = useState(0);

  // Create & delete artist state
  const [showCreateArtist, setShowCreateArtist] = useState(false);
  const [newArtistName, setNewArtistName] = useState('');
  const [newArtistUsername, setNewArtistUsername] = useState('');
  const [newArtistGenre, setNewArtistGenre] = useState('Zed Beats');
  const [newArtistCity, setNewArtistCity] = useState('Lusaka');
  const [newArtistCountry, setNewArtistCountry] = useState('Zambia');
  const [newArtistBio, setNewArtistBio] = useState('');
  const [newArtistAvatarFile, setNewArtistAvatarFile] = useState<File | null>(null);
  const [newArtistAvatarPreview, setNewArtistAvatarPreview] = useState('');
  const [newArtistCoverFile, setNewArtistCoverFile] = useState<File | null>(null);
  const [newArtistCoverPreview, setNewArtistCoverPreview] = useState('');
  const [newArtistVerified, setNewArtistVerified] = useState(true);
  const [newArtistFeatured, setNewArtistFeatured] = useState(false);
  const [creatingArtist, setCreatingArtist] = useState(false);
  const [confirmDeleteArtistUid, setConfirmDeleteArtistUid] = useState<string | null>(null);
  const [deletingArtistId, setDeletingArtistId] = useState<string | null>(null);

  const songArtworkInputRef = useRef<HTMLInputElement>(null);
  const songAudioInputRef = useRef<HTMLInputElement>(null);
  const artistAvatarInputRef = useRef<HTMLInputElement>(null);
  const artistCoverInputRef = useRef<HTMLInputElement>(null);
  const newArtistAvatarInputRef = useRef<HTMLInputElement>(null);
  const newArtistCoverInputRef = useRef<HTMLInputElement>(null);

  const mergedSongs = useMemo(() => {
    const map = new Map<string, MusicTrack>();
    for (const t of [...allTracksAdmin, ...tracks]) {
      if (t?.id) map.set(t.id, t);
    }
    return Array.from(map.values()).sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  }, [allTracksAdmin, tracks]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedSongs.filter((t) => {
      if (statusFilter === 'published' && !t.isPublished) return false;
      if (statusFilter === 'hidden' && t.isPublished) return false;
      if (statusFilter === 'featured' && !t.featured) return false;
      if (!q) return true;
      return (
        (t.title || '').toLowerCase().includes(q) ||
        (t.artistName || '').toLowerCase().includes(q) ||
        (t.featuring || '').toLowerCase().includes(q) ||
        (t.genre || '').toLowerCase().includes(q) ||
        (t.producer || '').toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });
  }, [mergedSongs, searchQuery, statusFilter]);

  const mergedArtists = useMemo<ArtistRecord[]>(() => {
    const map = new Map<string, ArtistRecord>();
    const tracksByArtist = new Map<string, number>();
    for (const t of mergedSongs) {
      if (t.artistId) tracksByArtist.set(t.artistId, (tracksByArtist.get(t.artistId) || 0) + 1);
    }
    for (const p of profiles) {
      map.set(p.uid, {
        uid: p.uid,
        displayName: p.displayName || 'Zedvevo Member',
        username: p.username || '',
        role: p.role || 'listener',
        avatarUrl: p.avatarUrl || '',
        coverUrl: p.coverUrl || '',
        bio: p.bio || '',
        genre: p.genre || '',
        country: p.country || '',
        city: p.city || '',
        location: p.location || '',
        contactEmail: p.contactEmail || '',
        contactPhone: p.contactPhone || '',
        socialLinks: p.socialLinks || {},
        verified: Boolean(p.verified),
        featured: Boolean(p.featured),
        followersCount: p.followersCount || 0,
        tracksCount: tracksByArtist.get(p.uid) || 0,
      });
    }
    for (const a of artistProfiles) {
      const existing = map.get(a.uid);
      if (existing) {
        if (!existing.genre && a.genre) existing.genre = a.genre;
        if (!existing.country && a.country) existing.country = a.country;
        if (!existing.city && a.city) existing.city = a.city;
        if (!existing.bio && a.bio) existing.bio = a.bio;
        if (!existing.avatarUrl && a.avatarUrl) existing.avatarUrl = a.avatarUrl;
        if (a.verified) existing.verified = true;
      } else {
        map.set(a.uid, {
          uid: a.uid,
          displayName: a.artistName || 'Zedvevo Artist',
          username: '',
          role: 'artist',
          avatarUrl: a.avatarUrl || '',
          coverUrl: '',
          bio: a.bio || '',
          genre: a.genre || '',
          country: a.country || '',
          city: a.city || '',
          location: '',
          contactEmail: '',
          contactPhone: '',
          socialLinks: {},
          verified: Boolean(a.verified),
          featured: false,
          followersCount: a.followersCount || 0,
          tracksCount: tracksByArtist.get(a.uid) || 0,
        });
      }
    }
    for (const u of allUsers) {
      const existing = map.get(u.uid);
      if (existing) {
        if (!existing.contactEmail && u.email) existing.contactEmail = u.email;
      } else if (u.role === 'artist' || u.role === 'creator' || u.role === 'label' || tracksByArtist.has(u.uid)) {
        map.set(u.uid, {
          uid: u.uid,
          displayName: u.displayName || u.email || 'Zedvevo Artist',
          username: '',
          role: u.role || 'artist',
          avatarUrl: '',
          coverUrl: '',
          bio: '',
          genre: '',
          country: '',
          city: '',
          location: '',
          contactEmail: u.email || '',
          contactPhone: '',
          socialLinks: {},
          verified: false,
          featured: false,
          followersCount: 0,
          tracksCount: tracksByArtist.get(u.uid) || 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (b.tracksCount !== a.tracksCount) return b.tracksCount - a.tracksCount;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [profiles, artistProfiles, allUsers, mergedSongs]);

  const filteredArtists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedArtists.filter((a) => {
      if (statusFilter === 'featured' && !a.featured) return false;
      if (!q) return true;
      return (
        a.displayName.toLowerCase().includes(q) ||
        a.username.toLowerCase().includes(q) ||
        a.genre.toLowerCase().includes(q) ||
        a.contactEmail.toLowerCase().includes(q) ||
        a.uid.toLowerCase().includes(q)
      );
    });
  }, [mergedArtists, searchQuery, statusFilter]);

  const selectedSong = useMemo(
    () => mergedSongs.find((t) => t.id === selectedSongId) || null,
    [mergedSongs, selectedSongId]
  );

  const selectedArtist = useMemo(
    () => mergedArtists.find((a) => a.uid === selectedArtistUid) || null,
    [mergedArtists, selectedArtistUid]
  );

  const selectedArtistImpact = useMemo(() => {
    if (!selectedArtist) return { songs: 0, albums: 0, videos: 0 };
    return {
      songs: mergedSongs.filter((t) => t.artistId === selectedArtist.uid).length,
      albums: albums.filter((a) => a.artistId === selectedArtist.uid).length,
      videos: videos.filter((v) => v.artistId === selectedArtist.uid).length,
    };
  }, [selectedArtist, mergedSongs, albums, videos]);

  const clearObjectUrls = useCallback(() => {
    setSongArtworkPreviewUrl((prev) => {
      if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
    setArtistAvatarPreviewUrl((prev) => {
      if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
    setArtistCoverPreviewUrl((prev) => {
      if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
  }, []);

  useEffect(() => {
    return () => {
      if (songArtworkPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(songArtworkPreviewUrl);
      if (artistAvatarPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(artistAvatarPreviewUrl);
      if (artistCoverPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(artistCoverPreviewUrl);
    };
  }, [songArtworkPreviewUrl, artistAvatarPreviewUrl, artistCoverPreviewUrl]);

  const handleSelectSong = (track: MusicTrack) => {
    clearObjectUrls();
    setSelectedSongId(track.id);
    setSongDraft(buildSongDraft(track));
    setSongArtworkFile(null);
    setSongCrop(DEFAULT_CROP);
    setReplacementAudioName('');
    setAudioFileSize(null);
    setAudioProbeDuration(track.durationSec || null);
    setInlineFeedback(null);
  };

  const handleSelectArtist = (artist: ArtistRecord) => {
    clearObjectUrls();
    setShowCreateArtist(false);
    setConfirmDeleteArtistUid(null);
    setSelectedArtistUid(artist.uid);
    setArtistDraft(buildArtistDraft(artist));
    setArtistAvatarFile(null);
    setArtistCoverFile(null);
    setArtistAvatarCrop(DEFAULT_CROP);
    setArtistCoverCrop(DEFAULT_CROP);
    setInlineFeedback(null);
  };

  useEffect(() => {
    return () => {
      if (newArtistAvatarPreview.startsWith('blob:')) URL.revokeObjectURL(newArtistAvatarPreview);
      if (newArtistCoverPreview.startsWith('blob:')) URL.revokeObjectURL(newArtistCoverPreview);
    };
  }, [newArtistAvatarPreview, newArtistCoverPreview]);

  const resetCreateArtistForm = () => {
    if (newArtistAvatarPreview.startsWith('blob:')) URL.revokeObjectURL(newArtistAvatarPreview);
    if (newArtistCoverPreview.startsWith('blob:')) URL.revokeObjectURL(newArtistCoverPreview);
    setNewArtistName('');
    setNewArtistUsername('');
    setNewArtistGenre('Zed Beats');
    setNewArtistCity('Lusaka');
    setNewArtistCountry('Zambia');
    setNewArtistBio('');
    setNewArtistAvatarFile(null);
    setNewArtistAvatarPreview('');
    setNewArtistCoverFile(null);
    setNewArtistCoverPreview('');
    setNewArtistVerified(true);
    setNewArtistFeatured(false);
  };

  const handleOpenCreateArtist = () => {
    resetCreateArtistForm();
    setMode('artists');
    setShowCreateArtist(true);
    setConfirmDeleteArtistUid(null);
    setInlineFeedback(null);
  };

  const handlePickNewArtistImage = (kind: 'avatar' | 'cover', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    deferResetFileInput(e.currentTarget);
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|svg|ico)$/i.test(file.name || '')) {
      setInlineFeedback({ type: 'error', text: 'Please select a valid image file (JPG, PNG, or WebP).' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setInlineFeedback({ type: 'error', text: 'Image must be 15 MB or smaller.' });
      return;
    }
    const objUrl = URL.createObjectURL(file);
    if (kind === 'avatar') {
      if (newArtistAvatarPreview.startsWith('blob:')) URL.revokeObjectURL(newArtistAvatarPreview);
      setNewArtistAvatarFile(file);
      setNewArtistAvatarPreview(objUrl);
    } else {
      if (newArtistCoverPreview.startsWith('blob:')) URL.revokeObjectURL(newArtistCoverPreview);
      setNewArtistCoverFile(file);
      setNewArtistCoverPreview(objUrl);
    }
  };

  const handleCreateArtist = async () => {
    const cleanName = newArtistName.trim();
    if (!cleanName) {
      setInlineFeedback({ type: 'error', text: 'Artist display name is required.' });
      return;
    }
    setCreatingArtist(true);
    setInlineFeedback(null);
    try {
      let avatarUrl = '';
      let coverUrl = '';
      if (newArtistAvatarFile) {
        const up = await uploadDeviceFile(newArtistAvatarFile);
        avatarUrl = up.url;
      }
      if (newArtistCoverFile) {
        const up = await uploadDeviceFile(newArtistCoverFile);
        coverUrl = up.url;
      }
      const createdUid = await adminCreateArtistProfile({
        displayName: cleanName,
        username: newArtistUsername.trim().replace(/^@+/, '') || undefined,
        genre: newArtistGenre.trim() || undefined,
        city: newArtistCity.trim() || undefined,
        country: newArtistCountry.trim() || undefined,
        bio: newArtistBio.trim() || undefined,
        avatarUrl: avatarUrl || undefined,
        coverUrl: coverUrl || undefined,
        verified: newArtistVerified,
        featured: newArtistFeatured,
      });
      resetCreateArtistForm();
      setShowCreateArtist(false);
      setSelectedArtistUid(createdUid);
      setArtistDraft({
        displayName: cleanName,
        username: newArtistUsername.trim().replace(/^@+/, ''),
        avatarUrl,
        coverUrl,
        bio: newArtistBio.trim(),
        genre: newArtistGenre.trim(),
        country: newArtistCountry.trim(),
        city: newArtistCity.trim(),
        location: [newArtistCity.trim(), newArtistCountry.trim()].filter(Boolean).join(', '),
        contactEmail: '',
        contactPhone: '',
        socialLinks: {},
        verified: newArtistVerified,
        featured: newArtistFeatured,
      });
      void purgeStaleBrowserCaches(true);
      broadcastLiveDataSync('artist-created');
      const msg = `Created artist "${cleanName}" and synced to Supabase.`;
      setInlineFeedback({ type: 'success', text: msg });
      onSuccess(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create artist profile.';
      setInlineFeedback({ type: 'error', text: msg });
      onError(msg);
    } finally {
      setCreatingArtist(false);
    }
  };

  const handleDeleteArtist = async (artist: ArtistRecord) => {
    if (artist.uid === firebaseUser?.uid) {
      setInlineFeedback({ type: 'error', text: 'You cannot delete your own active admin account.' });
      return;
    }
    setDeletingArtistId(artist.uid);
    setInlineFeedback(null);
    try {
      await adminDeleteArtistProfile(artist.uid);
      setConfirmDeleteArtistUid(null);
      setSelectedArtistUid(null);
      setArtistDraft(null);
      void purgeStaleBrowserCaches(true);
      broadcastLiveDataSync('artist-deleted');
      const msg = `Deleted artist "${artist.displayName}" from Supabase.`;
      setInlineFeedback({ type: 'success', text: msg });
      onSuccess(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete artist profile.';
      setInlineFeedback({ type: 'error', text: msg });
      onError(msg);
    } finally {
      setDeletingArtistId(null);
    }
  };

  // Probe existing audio file size via HEAD (best effort, CORS-safe)
  useEffect(() => {
    const url = songDraft?.audioUrl;
    if (!url || !selectedSongId) {
      setAudioFileSize(null);
      return;
    }
    let cancelled = false;
    fetch(url, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        const len = res.headers.get('content-length');
        const num = len ? Number(len) : NaN;
        setAudioFileSize(Number.isFinite(num) && num > 0 ? num : null);
      })
      .catch(() => {
        if (!cancelled) setAudioFileSize(null);
      });
    return () => {
      cancelled = true;
    };
  }, [songDraft?.audioUrl, selectedSongId]);

  const appendVersionSnapshot = (snap: ContentVersionSnapshot) => {
    setVersions((prev) => {
      const next = [snap, ...prev].slice(0, 60);
      saveVersionHistory(next);
      return next;
    });
  };

  const latestSongVersion = useMemo(
    () => (selectedSongId ? versions.find((v) => v.entityType === 'song' && v.entityId === selectedSongId) || null : null),
    [versions, selectedSongId]
  );

  const latestArtistVersion = useMemo(
    () => (selectedArtistUid ? versions.find((v) => v.entityType === 'artist' && v.entityId === selectedArtistUid) || null : null),
    [versions, selectedArtistUid]
  );

  const handlePickSongArtwork = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    deferResetFileInput(e.currentTarget);
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|svg|ico)$/i.test(file.name || '')) {
      setInlineFeedback({ type: 'error', text: 'Please select a valid image file (JPG, PNG, or WebP).' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setInlineFeedback({ type: 'error', text: 'Artwork image must be 15 MB or smaller.' });
      return;
    }
    if (songArtworkPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(songArtworkPreviewUrl);
    const objUrl = URL.createObjectURL(file);
    setSongArtworkFile(file);
    setSongArtworkPreviewUrl(objUrl);
    setSongCrop(DEFAULT_CROP);
    setInlineFeedback({ type: 'success', text: 'Artwork loaded into preview. Adjust crop/zoom, then click Save Changes or Apply Crop Now.' });
  };

  const uploadCroppedSongArtwork = async (): Promise<{
    coverUrl: string;
    ogImageUrl: string;
    mobileThumbnailUrl: string;
    thumbnailVariants: ThumbnailVariants;
  } | null> => {
    const sourceUrl = songArtworkPreviewUrl || songDraft?.coverUrl || '';
    if (!sourceUrl) return null;
    setArtworkUploading(true);
    setArtworkProgress(10);
    try {
      const slugBase = (selectedSong?.slug || selectedSong?.id || 'track').replace(/[^a-z0-9-_]/gi, '-');
      const stamp = Date.now();
      const [coverBlob, thumbBlob, ogBlob, mobileBlob] = await Promise.all([
        renderCroppedBlob(sourceUrl, 1000, 1000, songCrop, 'image/jpeg', 0.92),
        renderCroppedBlob(sourceUrl, 1280, 720, songCrop, 'image/jpeg', 0.9),
        renderCroppedBlob(sourceUrl, 1200, 630, songCrop, 'image/jpeg', 0.88),
        renderCroppedBlob(sourceUrl, 480, 270, songCrop, 'image/jpeg', 0.85),
      ]);
      setArtworkProgress(35);

      const coverFile = new File([coverBlob], `${slugBase}-cover-${stamp}.jpg`, { type: 'image/jpeg' });
      const coverUploaded = await uploadDeviceFile(coverFile, (p) => setArtworkProgress(35 + Math.round(p * 0.35)));
      setArtworkProgress(72);

      const [thumbUploaded, ogUploaded, mobileUploaded] = await Promise.all([
        uploadDeviceFile(new File([thumbBlob], `${slugBase}-1280x720-${stamp}.jpg`, { type: 'image/jpeg' })),
        uploadDeviceFile(new File([ogBlob], `${slugBase}-og-1200x630-${stamp}.jpg`, { type: 'image/jpeg' })),
        uploadDeviceFile(new File([mobileBlob], `${slugBase}-480x270-${stamp}.jpg`, { type: 'image/jpeg' })),
      ]);
      setArtworkProgress(100);

      return {
        coverUrl: coverUploaded.url,
        ogImageUrl: ogUploaded.url,
        mobileThumbnailUrl: mobileUploaded.url,
        thumbnailVariants: {
          cover1000: coverUploaded.url,
          thumb1280: thumbUploaded.url,
          og1200: ogUploaded.url,
          mobile480: mobileUploaded.url,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Artwork crop upload failed.';
      throw new Error(msg);
    } finally {
      setArtworkUploading(false);
    }
  };

  const handleApplySongCropNow = async () => {
    if (!songDraft) return;
    setInlineFeedback(null);
    try {
      const result = await uploadCroppedSongArtwork();
      if (!result) return;
      setSongDraft((prev) =>
        prev
          ? {
              ...prev,
              coverUrl: result.coverUrl,
              ogImageUrl: result.ogImageUrl,
              mobileThumbnailUrl: result.mobileThumbnailUrl,
              thumbnailVariants: result.thumbnailVariants,
            }
          : prev
      );
      setSongArtworkFile(null);
      if (songArtworkPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(songArtworkPreviewUrl);
      setSongArtworkPreviewUrl('');
      setSongCrop(DEFAULT_CROP);
      setInlineFeedback({ type: 'success', text: 'Cropped artwork and all thumbnail sizes uploaded. Click Save Changes to apply live.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload cropped artwork.';
      setInlineFeedback({ type: 'error', text: msg });
      onError(msg);
    }
  };

  const handleReplaceAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    deferResetFileInput(e.currentTarget);
    if (!file || !songDraft) return;
    const lowerName = file.name.toLowerCase();
    const validExt = ALLOWED_AUDIO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!file.type.startsWith('audio/') && !validExt) {
      setInlineFeedback({ type: 'error', text: 'Invalid audio format. Use MP3, WAV, M4A, AAC, OGG, or FLAC.' });
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      setInlineFeedback({ type: 'error', text: 'Audio file must be 120 MB or smaller.' });
      return;
    }

    setAudioUploading(true);
    setAudioProgress(5);
    setInlineFeedback(null);

    try {
      // Probe duration locally from the picked file before upload completes
      const probedDuration = await new Promise<number | null>((resolve) => {
        const tempUrl = URL.createObjectURL(file);
        const audio = document.createElement('audio');
        audio.preload = 'metadata';
        audio.onloadedmetadata = () => {
          const d = Number.isFinite(audio.duration) ? Math.round(audio.duration) : null;
          URL.revokeObjectURL(tempUrl);
          resolve(d);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(tempUrl);
          resolve(null);
        };
        audio.src = tempUrl;
      });

      const uploaded = await uploadDeviceFile(file, (p) => setAudioProgress(Math.max(5, Math.min(100, Math.round(p)))));
      setSongDraft((prev) =>
        prev
          ? {
              ...prev,
              audioUrl: uploaded.url,
              originalAudioUrl: uploaded.url,
              brandedAudioUrl: uploaded.url,
              durationSec: probedDuration ?? prev.durationSec,
              duration: probedDuration ? formatDuration(probedDuration) : prev.duration,
            }
          : prev
      );
      setAudioFileSize(file.size);
      setAudioProbeDuration(probedDuration ?? null);
      setReplacementAudioName(file.name);
      setInlineFeedback({
        type: 'success',
        text: `Audio file "${file.name}" uploaded (${formatBytes(file.size)}). Preview it below and click Save Changes to update live playback & downloads.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Audio upload failed.';
      setInlineFeedback({ type: 'error', text: msg });
      onError(msg);
    } finally {
      setAudioUploading(false);
    }
  };

  const handleSaveSong = async () => {
    if (!selectedSong || !songDraft) return;
    if (!songDraft.title.trim()) {
      setInlineFeedback({ type: 'error', text: 'Song title cannot be empty.' });
      return;
    }
    if (!songDraft.artistName.trim()) {
      setInlineFeedback({ type: 'error', text: 'Main artist name cannot be empty.' });
      return;
    }
    setSaving(true);
    setInlineFeedback(null);

    try {
      let nextCoverUrl = songDraft.coverUrl.trim();
      let nextOg = songDraft.ogImageUrl.trim();
      let nextMobile = songDraft.mobileThumbnailUrl.trim();
      let nextVariants = songDraft.thumbnailVariants;

      const cropChanged = songArtworkFile !== null || songCrop.zoom !== 1 || songCrop.offsetX !== 0 || songCrop.offsetY !== 0;
      if (songArtworkFile || (songArtworkPreviewUrl && cropChanged)) {
        const uploadedArt = await uploadCroppedSongArtwork();
        if (uploadedArt) {
          nextCoverUrl = uploadedArt.coverUrl;
          nextOg = uploadedArt.ogImageUrl;
          nextMobile = uploadedArt.mobileThumbnailUrl;
          nextVariants = uploadedArt.thumbnailVariants;
        }
      }

      const previousSnapshot = buildSongDraft(selectedSong);
      const nextPayload = {
        title: songDraft.title.trim(),
        ...(songDraft.artistId.trim() ? { artistId: songDraft.artistId.trim() } : {}),
        artistName: songDraft.artistName.trim(),
        featuring: songDraft.featuring.trim(),
        producer: songDraft.producer.trim(),
        album: songDraft.album.trim(),
        genre: songDraft.genre.trim() || 'Zed Beats',
        releaseDate: songDraft.releaseDate.trim() || selectedSong.releaseDate,
        description: songDraft.description.trim(),
        lyrics: songDraft.lyrics,
        coverUrl: nextCoverUrl,
        ogImageUrl: nextOg || nextCoverUrl,
        mobileThumbnailUrl: nextMobile || nextCoverUrl,
        thumbnailVariants: nextVariants,
        audioUrl: songDraft.audioUrl.trim(),
        originalAudioUrl: songDraft.originalAudioUrl.trim() || songDraft.audioUrl.trim(),
        brandedAudioUrl: songDraft.brandedAudioUrl.trim() || undefined,
        duration: songDraft.duration.trim() || selectedSong.duration,
        durationSec: songDraft.durationSec || selectedSong.durationSec,
        isPublished: songDraft.isPublished,
        downloadPermitted: songDraft.downloadPermitted,
        featured: songDraft.featured,
        editorsPick: songDraft.editorsPick,
        exclusive: songDraft.exclusive,
      };

      const changedFields = Object.keys(nextPayload).filter((k) => {
        const prevVal = (previousSnapshot as unknown as Record<string, unknown>)[k];
        const nextVal = (nextPayload as unknown as Record<string, unknown>)[k];
        return JSON.stringify(prevVal) !== JSON.stringify(nextVal);
      });

      await adminUpdateSongFull(selectedSong.id, {
        ...nextPayload,
        cleanupReplacedMedia: Boolean(
          songArtworkFile ||
            nextCoverUrl !== (selectedSong.coverUrl || '') ||
            nextPayload.audioUrl !== (selectedSong.audioUrl || '')
        ),
      });

      appendVersionSnapshot({
        id: `ver_${Date.now()}`,
        entityType: 'song',
        entityId: selectedSong.id,
        entityLabel: `${nextPayload.title} — ${nextPayload.artistName}`,
        editedByEmail: firebaseUser?.email || 'admin',
        editedByUid: firebaseUser?.uid || 'unknown',
        savedAt: new Date().toISOString(),
        changedFields,
        previous: previousSnapshot as unknown as Record<string, unknown>,
        updated: nextPayload as unknown as Record<string, unknown>,
      });

      setSongArtworkFile(null);
      if (songArtworkPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(songArtworkPreviewUrl);
      setSongArtworkPreviewUrl('');
      setSongCrop(DEFAULT_CROP);
      setSongDraft((prev) =>
        prev
          ? {
              ...prev,
              coverUrl: nextCoverUrl,
              ogImageUrl: nextOg || nextCoverUrl,
              mobileThumbnailUrl: nextMobile || nextCoverUrl,
              thumbnailVariants: nextVariants,
            }
          : prev
      );
      const msg = `Saved "${nextPayload.title}" successfully while preserving existing URL, likes, plays, comments, and downloads.`;
      void purgeStaleBrowserCaches(true);
      broadcastLiveDataSync('song-saved');
      setInlineFeedback({ type: 'success', text: msg });
      onSuccess(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save song changes.';
      setInlineFeedback({ type: 'error', text: msg });
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreSongVersion = (snap: ContentVersionSnapshot) => {
    if (!snap.previous) return;
    const restored = snap.previous as unknown as SongDraft;
    setSongDraft({ ...restored });
    setSongArtworkFile(null);
    setSongCrop(DEFAULT_CROP);
    setInlineFeedback({
      type: 'success',
      text: `Loaded previous version from ${new Date(snap.savedAt).toLocaleString()}. Review preview and click Save Changes to restore live.`,
    });
  };

  const handlePickArtistMedia = (kind: 'avatar' | 'cover', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    deferResetFileInput(e.currentTarget);
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|svg|ico)$/i.test(file.name || '')) {
      setInlineFeedback({ type: 'error', text: 'Please select a valid image file (JPG, PNG, or WebP).' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setInlineFeedback({ type: 'error', text: 'Image must be 15 MB or smaller.' });
      return;
    }
    const objUrl = URL.createObjectURL(file);
    if (kind === 'avatar') {
      if (artistAvatarPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(artistAvatarPreviewUrl);
      setArtistAvatarFile(file);
      setArtistAvatarPreviewUrl(objUrl);
      setArtistAvatarCrop(DEFAULT_CROP);
    } else {
      if (artistCoverPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(artistCoverPreviewUrl);
      setArtistCoverFile(file);
      setArtistCoverPreviewUrl(objUrl);
      setArtistCoverCrop(DEFAULT_CROP);
    }
  };

  const uploadArtistImage = async (kind: 'avatar' | 'cover'): Promise<string | null> => {
    const source = kind === 'avatar' ? artistAvatarPreviewUrl || artistDraft?.avatarUrl : artistCoverPreviewUrl || artistDraft?.coverUrl;
    if (!source || !selectedArtist) return null;
    setArtistMediaUploading(kind);
    setArtistMediaProgress(15);
    try {
      const targetW = kind === 'avatar' ? 800 : 1280;
      const targetH = kind === 'avatar' ? 800 : 540;
      const crop = kind === 'avatar' ? artistAvatarCrop : artistCoverCrop;
      const blob = await renderCroppedBlob(source, targetW, targetH, crop, 'image/jpeg', 0.9);
      const file = new File([blob], `artist-${selectedArtist.uid}-${kind}-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const uploaded = await uploadDeviceFile(file, (p) => setArtistMediaProgress(15 + Math.round(p * 0.85)));
      setArtistMediaProgress(100);
      return uploaded.url;
    } finally {
      setArtistMediaUploading(null);
    }
  };

  const handleSaveArtist = async () => {
    if (!selectedArtist || !artistDraft) return;
    if (!artistDraft.displayName.trim()) {
      setInlineFeedback({ type: 'error', text: 'Artist display name cannot be empty.' });
      return;
    }
    setSaving(true);
    setInlineFeedback(null);

    try {
      let nextAvatar = artistDraft.avatarUrl.trim();
      let nextCover = artistDraft.coverUrl.trim();

      if (artistAvatarFile) {
        const up = await uploadArtistImage('avatar');
        if (up) nextAvatar = up;
      }
      if (artistCoverFile) {
        const up = await uploadArtistImage('cover');
        if (up) nextCover = up;
      }

      const previousSnapshot = buildArtistDraft(selectedArtist);
      const nextPayload: ArtistDraft = {
        ...artistDraft,
        displayName: artistDraft.displayName.trim(),
        username: artistDraft.username.trim().replace(/^@+/, ''),
        avatarUrl: nextAvatar,
        coverUrl: nextCover,
      };

      const changedFields = Object.keys(nextPayload).filter((k) => {
        const prevVal = (previousSnapshot as unknown as Record<string, unknown>)[k];
        const nextVal = (nextPayload as unknown as Record<string, unknown>)[k];
        return JSON.stringify(prevVal) !== JSON.stringify(nextVal);
      });

      const result = await adminUpdateArtistProfile(selectedArtist.uid, nextPayload);

      appendVersionSnapshot({
        id: `ver_${Date.now()}`,
        entityType: 'artist',
        entityId: selectedArtist.uid,
        entityLabel: nextPayload.displayName,
        editedByEmail: firebaseUser?.email || 'admin',
        editedByUid: firebaseUser?.uid || 'unknown',
        savedAt: new Date().toISOString(),
        changedFields,
        previous: previousSnapshot as unknown as Record<string, unknown>,
        updated: nextPayload as unknown as Record<string, unknown>,
      });

      setArtistAvatarFile(null);
      setArtistCoverFile(null);
      if (artistAvatarPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(artistAvatarPreviewUrl);
      if (artistCoverPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(artistCoverPreviewUrl);
      setArtistAvatarPreviewUrl('');
      setArtistCoverPreviewUrl('');
      setArtistDraft(nextPayload);

      const cascadeSummary =
        result.updatedTracks + result.updatedAlbums + result.updatedVideos > 0
          ? ` Updated ${result.updatedTracks} song(s), ${result.updatedAlbums} album(s), and ${result.updatedVideos} video(s) with zero broken links.`
          : '';
      const msg = `Saved artist profile "${nextPayload.displayName}".${cascadeSummary}`;
      void purgeStaleBrowserCaches(true);
      broadcastLiveDataSync('artist-saved');
      setInlineFeedback({ type: 'success', text: msg });
      onSuccess(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save artist profile.';
      setInlineFeedback({ type: 'error', text: msg });
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreArtistVersion = (snap: ContentVersionSnapshot) => {
    if (!snap.previous) return;
    setArtistDraft({ ...(snap.previous as unknown as ArtistDraft) });
    setArtistAvatarFile(null);
    setArtistCoverFile(null);
    setInlineFeedback({
      type: 'success',
      text: `Loaded previous artist version from ${new Date(snap.savedAt).toLocaleString()}. Click Save Changes to restore live.`,
    });
  };

  const activeSongPreviewImage = songArtworkPreviewUrl || songDraft?.coverUrl || '';
  const activeArtistAvatarPreview = artistAvatarPreviewUrl || artistDraft?.avatarUrl || '';
  const activeArtistCoverPreview = artistCoverPreviewUrl || artistDraft?.coverUrl || '';

  const previewImageStyle = (crop: CropState): React.CSSProperties => ({
    transform: `scale(${crop.zoom}) translate(${-crop.offsetX * 0.25}%, ${-crop.offsetY * 0.25}%)`,
    transformOrigin: 'center center',
    transition: 'transform 120ms ease-out',
  });

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-3xl zed-discover-gradient text-white p-5 sm:p-6 shadow-lg border border-white/15">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#C8F900]">
              <Sparkles className="w-4 h-4" />
              Admin Content Management
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight">
              Advanced Artist & Song Editor
            </h2>
            <p className="text-sm text-white/85 max-w-2xl leading-relaxed">
              Edit published songs, replace artwork with interactive cropping and auto-sized thumbnails, swap audio files safely, and update artist profiles across Zedvevo without breaking links, plays, likes, comments, or downloads.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'songs', label: `Songs (${mergedSongs.length})`, icon: Music2 },
                { id: 'artists', label: `Artists (${mergedArtists.length})`, icon: Users },
                { id: 'history', label: `History (${versions.length})`, icon: History },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMode(tab.id);
                    setInlineFeedback(null);
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-extrabold transition cursor-pointer ${
                    active
                      ? 'bg-[#C8F900] text-[#05050A] shadow-md'
                      : 'bg-black/35 text-white hover:bg-black/55 border border-white/20'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Global feedback banner */}
      {inlineFeedback && (
        <div
          className={`flex items-start gap-3 p-4 rounded-2xl border text-sm font-semibold ${
            inlineFeedback.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
          }`}
        >
          {inlineFeedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-relaxed">{inlineFeedback.text}</span>
          <button
            type="button"
            onClick={() => setInlineFeedback(null)}
            className="text-current/70 hover:text-current cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* HISTORY TAB */}
      {mode === 'history' && (
        <div className="ios-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-lg font-black text-white">Content Edit History & Version Snapshots</h3>
              <p className="text-sm text-zinc-400">
                Every save logs an entry in Admin Audit Logs and keeps a restorable snapshot here.
              </p>
            </div>
          </div>

          {versions.length === 0 ? (
            <div className="p-10 text-center rounded-2xl bg-[#0B0B12] border border-dashed border-white/15">
              <Clock className="w-8 h-8 mx-auto text-zinc-500 mb-2" />
              <p className="text-sm font-bold text-white">No content edits recorded in this browser yet.</p>
              <p className="text-xs text-zinc-400 mt-1">
                Edit any song or artist to generate restorable snapshots with previous and updated values.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {versions.map((snap) => (
                <div
                  key={snap.id}
                  className="p-4 rounded-2xl border border-white/10 bg-[#151520] flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase ${
                          snap.entityType === 'song'
                            ? 'bg-[#C8F900]/15 text-[#C8F900]'
                            : 'bg-[#D946EF]/20 text-[#F0ABFC]'
                        }`}
                      >
                        {snap.entityType}
                      </span>
                      <span className="font-black text-white text-sm">{snap.entityLabel}</span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      Edited by <strong className="text-zinc-200">{snap.editedByEmail}</strong> on{' '}
                      {new Date(snap.savedAt).toLocaleString()}
                    </p>
                    <p className="text-xs text-zinc-400">
                      Changed fields:{' '}
                      <span className="font-semibold text-white">
                        {snap.changedFields.length > 0 ? snap.changedFields.join(', ') : 'metadata refresh'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (snap.entityType === 'song') {
                        const found = mergedSongs.find((t) => t.id === snap.entityId);
                        if (found) {
                          setMode('songs');
                          handleSelectSong(found);
                          setTimeout(() => handleRestoreSongVersion(snap), 50);
                        } else {
                          onError('Song record no longer found.');
                        }
                      } else {
                        const found = mergedArtists.find((a) => a.uid === snap.entityId);
                        if (found) {
                          setMode('artists');
                          handleSelectArtist(found);
                          setTimeout(() => handleRestoreArtistVersion(snap), 50);
                        } else {
                          onError('Artist profile no longer found.');
                        }
                      }
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#C8F900] text-[#05050A] text-xs font-extrabold hover:bg-[#D4FF26] shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore Snapshot
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SONGS & ARTISTS WORKSPACE */}
      {mode !== 'history' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT LIST PANEL */}
          <div className="xl:col-span-4 ios-card rounded-3xl overflow-hidden">
            <div className="p-4 border-b border-white/10 space-y-3 bg-[#0B0B12]">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={mode === 'songs' ? 'Search songs by title, artist, genre...' : 'Search artists by name, handle, email...'}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(mode === 'songs'
                    ? (['all', 'published', 'hidden', 'featured'] as const)
                    : (['all', 'featured'] as const)
                  ).map((flt) => (
                    <button
                      key={flt}
                      type="button"
                      onClick={() => setStatusFilter(flt)}
                      className={`px-3 py-1.5 rounded-full text-xs font-extrabold capitalize transition cursor-pointer ${
                        statusFilter === flt
                          ? 'bg-[#C8F900] text-[#05050A]'
                          : 'bg-[#151520] text-zinc-300 border border-white/15 hover:bg-white/10'
                      }`}
                    >
                      {flt}
                    </button>
                  ))}
                </div>
                {mode === 'artists' && (
                  <button
                    type="button"
                    onClick={handleOpenCreateArtist}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold shadow-sm cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Artist
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-[640px] overflow-y-auto divide-y divide-white/10">
              {mode === 'songs' ? (
                filteredSongs.length === 0 ? (
                  <p className="p-6 text-center text-sm text-zinc-400">No matching songs found.</p>
                ) : (
                  filteredSongs.map((track) => {
                    const art = resolveTrackArtwork(track);
                    const isSelected = selectedSongId === track.id;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => handleSelectSong(track)}
                        className={`w-full text-left p-3.5 flex items-center gap-3 transition cursor-pointer ${
                          isSelected ? 'bg-[#C8F900]/10 border-l-4 border-[#C8F900]' : 'hover:bg-white/5'
                        }`}
                      >
                        <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#151520] shrink-0 border border-white/15">
                          <ImageWithFallback src={art.cover1000} alt={track.title} label="Song" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-extrabold text-white leading-snug break-words">
                            {track.title}
                          </div>
                          <div className="text-xs font-semibold text-zinc-400 truncate">
                            {track.artistName}
                            {track.featuring ? ` ft. ${track.featuring}` : ''}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                                track.isPublished
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {track.isPublished ? 'Published' : 'Hidden'}
                            </span>
                            {track.featured && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-[#C8F900]/20 text-[#C8F900]">
                                Featured
                              </span>
                            )}
                            <span className="text-[10px] text-zinc-400 font-medium">
                              {(track.plays || 0).toLocaleString()} plays
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )
              ) : filteredArtists.length === 0 ? (
                <p className="p-6 text-center text-sm text-zinc-400">No matching artists found.</p>
              ) : (
                filteredArtists.map((artist) => {
                  const isSelected = selectedArtistUid === artist.uid;
                  return (
                    <button
                      key={artist.uid}
                      type="button"
                      onClick={() => handleSelectArtist(artist)}
                      className={`w-full text-left p-3.5 flex items-center gap-3 transition cursor-pointer ${
                        isSelected ? 'bg-[#C8F900]/10 border-l-4 border-[#C8F900]' : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-[#151520] shrink-0 border border-white/15">
                        <ImageWithFallback src={artist.avatarUrl} alt={artist.displayName} label="Art" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-extrabold text-white break-words">
                            {artist.displayName}
                          </span>
                          {artist.verified && <ShieldCheck className="w-4 h-4 text-[#C8F900] shrink-0" />}
                        </div>
                        <div className="text-xs font-semibold text-zinc-400 truncate">
                          {artist.username ? `@${artist.username} · ` : ''}
                          {artist.tracksCount} song(s)
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-white/10 text-zinc-300 capitalize">
                            {artist.role}
                          </span>
                          {artist.featured && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-[#C8F900]/20 text-[#C8F900]">
                              Featured
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT EDITOR PANEL */}
          <div className="xl:col-span-8 space-y-5">
            {mode === 'songs' && (!selectedSong || !songDraft) && (
              <div className="ios-card rounded-3xl p-10 text-center space-y-2">
                <Disc3 className="w-10 h-10 mx-auto text-[#C8F900]" />
                <h3 className="text-lg font-black text-white">Select a song to edit</h3>
                <p className="text-sm text-zinc-400 max-w-md mx-auto">
                  Choose any published or hidden song from the left list to edit metadata, crop artwork, replace audio, preview across mobile and desktop, and save safely.
                </p>
              </div>
            )}

            {mode === 'artists' && showCreateArtist && (
              <div className="ios-card rounded-3xl border border-[#C8F900]/35 shadow-sm p-5 sm:p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-[#C8F900]">
                      New Artist Profile
                    </div>
                    <h3 className="text-lg font-black text-white">Add Artist to Zedvevo</h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Creates a real artist profile in Supabase with optional profile photo and cover artwork.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      resetCreateArtistForm();
                      setShowCreateArtist(false);
                    }}
                    className="p-2 rounded-xl border border-white/15 text-zinc-300 hover:bg-white/10 cursor-pointer"
                    aria-label="Close new artist form"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl border border-white/10 bg-[#151520] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase text-white">Profile Photo</span>
                      <button
                        type="button"
                        onClick={() => newArtistAvatarInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload
                      </button>
                      <input
                        ref={newArtistAvatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handlePickNewArtistImage('avatar', e)}
                      />
                    </div>
                    <div className="w-24 h-24 mx-auto rounded-full overflow-hidden border border-white/15 bg-[#0B0B12]">
                      <ImageWithFallback src={newArtistAvatarPreview} alt="New artist avatar" label="Photo" />
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl border border-white/10 bg-[#151520] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase text-white">Cover Image</span>
                      <button
                        type="button"
                        onClick={() => newArtistCoverInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload
                      </button>
                      <input
                        ref={newArtistCoverInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handlePickNewArtistImage('cover', e)}
                      />
                    </div>
                    <div className="aspect-[16/7] w-full rounded-xl overflow-hidden border border-white/15 bg-[#0B0B12]">
                      <ImageWithFallback src={newArtistCoverPreview} alt="New artist cover" label="Cover" />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-300">Display Name *</span>
                    <input
                      type="text"
                      value={newArtistName}
                      onChange={(e) => setNewArtistName(e.target.value)}
                      placeholder="e.g. Slapdee"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-semibold text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-300">Username / Handle</span>
                    <input
                      type="text"
                      value={newArtistUsername}
                      onChange={(e) => setNewArtistUsername(e.target.value)}
                      placeholder="optional handle"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-300">Primary Genre</span>
                    <input
                      type="text"
                      value={newArtistGenre}
                      onChange={(e) => setNewArtistGenre(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-300">City</span>
                    <input
                      type="text"
                      value={newArtistCity}
                      onChange={(e) => setNewArtistCity(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>
                  <label className="space-y-1.5 block md:col-span-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-300">Country</span>
                    <input
                      type="text"
                      value={newArtistCountry}
                      onChange={(e) => setNewArtistCountry(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>
                </div>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-300">Biography</span>
                  <textarea
                    rows={3}
                    value={newArtistBio}
                    onChange={(e) => setNewArtistBio(e.target.value)}
                    placeholder="Short artist biography..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-white/10 bg-[#151520] cursor-pointer">
                    <span className="text-xs font-extrabold text-white">Verified Artist Badge</span>
                    <input
                      type="checkbox"
                      checked={newArtistVerified}
                      onChange={(e) => setNewArtistVerified(e.target.checked)}
                      className="w-4 h-4 accent-[#C8F900]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-white/10 bg-[#151520] cursor-pointer">
                    <span className="text-xs font-extrabold text-white">Featured Creator</span>
                    <input
                      type="checkbox"
                      checked={newArtistFeatured}
                      onChange={(e) => setNewArtistFeatured(e.target.checked)}
                      className="w-4 h-4 accent-[#C8F900]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetCreateArtistForm();
                      setShowCreateArtist(false);
                    }}
                    className="px-4 py-2 rounded-full border border-white/15 text-xs font-extrabold text-zinc-300 hover:bg-white/10 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={creatingArtist}
                    onClick={handleCreateArtist}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold shadow-md cursor-pointer"
                  >
                    {creatingArtist ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    {creatingArtist ? 'Creating...' : 'Create Artist'}
                  </button>
                </div>
              </div>
            )}

            {mode === 'artists' && !showCreateArtist && (!selectedArtist || !artistDraft) && (
              <div className="ios-card rounded-3xl p-10 text-center space-y-3">
                <UserCheck className="w-10 h-10 mx-auto text-[#C8F900]" />
                <h3 className="text-lg font-black text-white">Select an artist to edit</h3>
                <p className="text-sm text-zinc-400 max-w-md mx-auto">
                  Choose any artist or creator profile to update display name, handle, bio, profile photo, cover artwork, and verification status — or create a new artist profile.
                </p>
                <button
                  type="button"
                  onClick={handleOpenCreateArtist}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold shadow-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add New Artist
                </button>
              </div>
            )}

            {/* SONG EDITOR */}
            {mode === 'songs' && selectedSong && songDraft && (
              <div className="space-y-5">
                {/* Action Bar */}
                <div className="ios-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-[#C8F900]">
                      Editing Existing Record (URL & stats preserved)
                    </div>
                    <h3 className="text-lg font-black text-white break-words">
                      {songDraft.title || 'Untitled Song'}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      ID: <code className="font-mono text-zinc-200">{selectedSong.id}</code> · {(selectedSong.plays || 0).toLocaleString()} plays · {(selectedSong.likes || 0).toLocaleString()} likes · {(selectedSong.downloads || 0).toLocaleString()} downloads
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPreviewPanel((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#C8F900]/40 text-[#C8F900] bg-[#C8F900]/10 hover:bg-[#C8F900]/20 text-xs font-extrabold cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      {showPreviewPanel ? 'Hide Preview' : 'Preview Changes'}
                    </button>
                    {latestSongVersion && (
                      <button
                        type="button"
                        onClick={() => handleRestoreSongVersion(latestSongVersion)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/15 text-zinc-200 bg-white/10 hover:bg-white/15 text-xs font-extrabold cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Restore Previous Version
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSongDraft(buildSongDraft(selectedSong));
                        setSongArtworkFile(null);
                        setSongCrop(DEFAULT_CROP);
                        setInlineFeedback(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/15 text-zinc-300 bg-[#151520] hover:bg-white/10 text-xs font-extrabold cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={saving || artworkUploading || audioUploading}
                      onClick={handleSaveSong}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold shadow-md cursor-pointer"
                    >
                      {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>

                {/* Live Content Preview */}
                {showPreviewPanel && (
                  <div className="ios-card rounded-3xl border border-[#C8F900]/35 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-black text-white uppercase tracking-wider">
                        Live Content Preview (Updates Instantly)
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'mobile', label: 'Mobile', icon: Smartphone },
                            { id: 'desktop', label: 'Desktop', icon: Monitor },
                            { id: 'thumbnails', label: 'Thumbnails', icon: ImageIcon },
                            { id: 'share', label: 'Share Preview', icon: Share2 },
                          ] as const
                        ).map((p) => {
                          const Icon = p.icon;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setPreviewMode(p.id)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold cursor-pointer ${
                                previewMode === p.id
                                  ? 'bg-[#C8F900] text-[#05050A]'
                                  : 'bg-[#151520] text-zinc-300 border border-white/10 hover:bg-white/10'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {previewMode === 'mobile' && (
                      <div className="max-w-[340px] mx-auto rounded-3xl bg-[#05050A] text-white p-4 shadow-xl border border-white/15 space-y-3">
                        <div className="aspect-square w-full rounded-2xl overflow-hidden bg-[#151520]">
                          <ImageWithFallback
                            src={activeSongPreviewImage}
                            alt={songDraft.title}
                            style={previewImageStyle(songCrop)}
                            label="Artwork Preview"
                          />
                        </div>
                        <div>
                          <div className="text-base font-black leading-snug break-words">{songDraft.title || 'Song Title'}</div>
                          <div className="text-xs text-[#C8F900] font-semibold mt-0.5">
                            {songDraft.artistName || 'Artist'}
                            {songDraft.featuring ? ` ft. ${songDraft.featuring}` : ''}
                          </div>
                          <div className="text-[11px] text-zinc-400 mt-1">
                            {songDraft.genre} · {songDraft.duration || '0:00'} · {songDraft.releaseDate}
                          </div>
                        </div>
                        {songDraft.audioUrl && (
                          <audio controls src={songDraft.audioUrl} className="w-full h-9" preload="metadata" />
                        )}
                      </div>
                    )}

                    {previewMode === 'desktop' && (
                      <div className="rounded-2xl zed-discover-gradient text-white p-5 flex flex-col md:flex-row gap-5 items-center border border-white/15">
                        <div className="w-36 h-36 rounded-2xl overflow-hidden shrink-0 bg-[#151520] shadow-lg">
                          <ImageWithFallback
                            src={activeSongPreviewImage}
                            alt={songDraft.title}
                            style={previewImageStyle(songCrop)}
                            label="Cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0 w-full space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#C8F900] text-[#05050A]">
                              {songDraft.genre}
                            </span>
                            {songDraft.featured && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-black/40 text-[#C8F900] border border-[#C8F900]/40">
                                Featured
                              </span>
                            )}
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-black/30 text-white">
                              {songDraft.isPublished ? 'Published' : 'Hidden'}
                            </span>
                          </div>
                          <h5 className="text-xl font-black break-words">{songDraft.title || 'Song Title'}</h5>
                          <p className="text-sm font-semibold text-[#C8F900]">
                            {songDraft.artistName || 'Artist'}
                            {songDraft.featuring ? ` ft. ${songDraft.featuring}` : ''}
                            {songDraft.producer ? ` · Prod. ${songDraft.producer}` : ''}
                          </p>
                          {songDraft.description && (
                            <p className="text-xs text-white/85 line-clamp-2">{songDraft.description}</p>
                          )}
                          {songDraft.audioUrl && (
                            <audio controls src={songDraft.audioUrl} className="w-full h-9 pt-1" preload="metadata" />
                          )}
                        </div>
                      </div>
                    )}

                    {previewMode === 'thumbnails' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-1.5">
                          <div className="text-xs font-extrabold text-zinc-300">Square Cover (1000×1000)</div>
                          <div className="aspect-square max-w-[180px] rounded-xl overflow-hidden border border-white/15 bg-[#0B0B12]">
                            <ImageWithFallback
                              src={activeSongPreviewImage}
                              alt="Square cover preview"
                              style={previewImageStyle(songCrop)}
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <div className="text-xs font-extrabold text-zinc-300">Card Thumbnail (1280×720)</div>
                          <div className="aspect-video w-full rounded-xl overflow-hidden border border-white/15 bg-[#0B0B12]">
                            <ImageWithFallback
                              src={songArtworkPreviewUrl || songDraft.thumbnailVariants?.thumb1280 || activeSongPreviewImage}
                              alt="16:9 thumbnail preview"
                              style={previewImageStyle(songCrop)}
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <div className="text-xs font-extrabold text-zinc-300">Mobile Card (480×270)</div>
                          <div className="aspect-video max-w-[200px] rounded-xl overflow-hidden border border-white/15 bg-[#0B0B12]">
                            <ImageWithFallback
                              src={songArtworkPreviewUrl || songDraft.mobileThumbnailUrl || activeSongPreviewImage}
                              alt="Mobile thumbnail preview"
                              style={previewImageStyle(songCrop)}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {previewMode === 'share' && (
                      <div className="max-w-lg mx-auto rounded-2xl overflow-hidden border border-white/15 bg-[#151520] shadow-sm">
                        <div className="aspect-[1200/630] w-full bg-[#05050A] overflow-hidden">
                          <ImageWithFallback
                            src={songArtworkPreviewUrl || songDraft.ogImageUrl || activeSongPreviewImage}
                            alt="Social share preview"
                            style={previewImageStyle(songCrop)}
                          />
                        </div>
                        <div className="p-3.5 space-y-1 bg-[#11111A]">
                          <div className="text-[11px] font-bold uppercase text-[#C8F900]">zedvevo.xyz</div>
                          <div className="text-sm font-black text-white break-words">
                            {songDraft.title || 'Song Title'} — {songDraft.artistName || 'Artist'}
                            {songDraft.featuring ? ` ft. ${songDraft.featuring}` : ''}
                          </div>
                          <div className="text-xs text-zinc-400 line-clamp-2">
                            {songDraft.description || `Stream and download ${songDraft.title} by ${songDraft.artistName} on Zedvevo.`}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Core Metadata Fields */}
                <div className="bg-[#11111A] rounded-3xl border border-white/10 shadow-sm p-5 space-y-4">
                  <h4 className="text-base font-black text-white">Song Details & Publishing Controls</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Song Title *</span>
                      <input
                        type="text"
                        value={songDraft.title}
                        onChange={(e) => setSongDraft({ ...songDraft, title: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Main Artist Name * (Admin Only)</span>
                      <input
                        type="text"
                        value={songDraft.artistName}
                        onChange={(e) => setSongDraft({ ...songDraft, artistName: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Link Artist Profile (Admin Only)</span>
                      <select
                        value={songDraft.artistId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          const matched = mergedArtists.find((a) => a.uid === nextId);
                          setSongDraft({
                            ...songDraft,
                            artistId: nextId,
                            ...(matched ? { artistName: matched.displayName } : {}),
                          });
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-white/15 bg-[#151520] text-sm font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                      >
                        <option value="" className="bg-[#151520] text-white">Keep current artist ID</option>
                        {mergedArtists.map((a) => (
                          <option key={a.uid} value={a.uid} className="bg-[#151520] text-white">
                            {a.displayName} {a.username ? `(@${a.username})` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Featured Artists</span>
                      <input
                        type="text"
                        value={songDraft.featuring}
                        placeholder="e.g. Artist B, Artist C"
                        onChange={(e) => setSongDraft({ ...songDraft, featuring: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Producer</span>
                      <input
                        type="text"
                        value={songDraft.producer}
                        placeholder="Producer name"
                        onChange={(e) => setSongDraft({ ...songDraft, producer: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Genre</span>
                      <input
                        type="text"
                        value={songDraft.genre}
                        onChange={(e) => setSongDraft({ ...songDraft, genre: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Release Date</span>
                      <input
                        type="date"
                        value={songDraft.releaseDate.slice(0, 10)}
                        onChange={(e) => setSongDraft({ ...songDraft, releaseDate: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                  </div>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Description</span>
                    <textarea
                      rows={3}
                      value={songDraft.description}
                      onChange={(e) => setSongDraft({ ...songDraft, description: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Lyrics</span>
                    <textarea
                      rows={5}
                      value={songDraft.lyrics}
                      placeholder="Optional song lyrics..."
                      onChange={(e) => setSongDraft({ ...songDraft, lyrics: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white placeholder:text-zinc-500 font-mono focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                    {(
                      [
                        { key: 'isPublished', label: 'Published (visible on site)' },
                        { key: 'downloadPermitted', label: 'Allow Downloads' },
                        { key: 'featured', label: 'Featured Song' },
                        { key: 'editorsPick', label: "Editor's Pick" },
                        { key: 'exclusive', label: 'Exclusive Release' },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.key}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-white/10 bg-[#151520] cursor-pointer"
                      >
                        <span className="text-xs font-extrabold text-white">{opt.label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(songDraft[opt.key])}
                          onChange={(e) => setSongDraft({ ...songDraft, [opt.key]: e.target.checked })}
                          className="w-4 h-4 accent-[#C8F900]"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* Artwork Crop & Replacement Editor */}
                <div className="bg-[#11111A] rounded-3xl border border-white/10 shadow-sm p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-base font-black text-white">Song Artwork Editor (Crop, Resize & Thumbnails)</h4>
                      <p className="text-xs text-zinc-400">
                        Automatically builds 1000×1000 cover, 1280×720 card, 1200×630 share image, and 480×270 mobile thumbnail.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => songArtworkInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Select New Artwork
                    </button>
                    <input
                      ref={songArtworkInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handlePickSongArtwork}
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
                    <div className="aspect-square max-w-[280px] mx-auto w-full rounded-2xl overflow-hidden border-2 border-[#C8F900]/40 bg-[#05050A] shadow-md">
                      <ImageWithFallback
                        src={activeSongPreviewImage}
                        alt="Song artwork editor preview"
                        style={previewImageStyle(songCrop)}
                        label="No artwork"
                      />
                    </div>
                    <div className="space-y-4">
                      <label className="block space-y-1">
                        <span className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-300">
                          <ZoomIn className="w-3.5 h-3.5 text-[#C8F900]" /> Zoom ({songCrop.zoom.toFixed(2)}×)
                        </span>
                        <input
                          type="range"
                          min={1}
                          max={2.6}
                          step={0.05}
                          value={songCrop.zoom}
                          onChange={(e) => setSongCrop({ ...songCrop, zoom: Number(e.target.value) })}
                          className="w-full accent-[#C8F900]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-extrabold text-zinc-300">
                          Horizontal Position ({songCrop.offsetX}%)
                        </span>
                        <input
                          type="range"
                          min={-100}
                          max={100}
                          step={2}
                          value={songCrop.offsetX}
                          onChange={(e) => setSongCrop({ ...songCrop, offsetX: Number(e.target.value) })}
                          className="w-full accent-[#C8F900]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-extrabold text-zinc-300">
                          Vertical Position ({songCrop.offsetY}%)
                        </span>
                        <input
                          type="range"
                          min={-100}
                          max={100}
                          step={2}
                          value={songCrop.offsetY}
                          onChange={(e) => setSongCrop({ ...songCrop, offsetY: Number(e.target.value) })}
                          className="w-full accent-[#C8F900]"
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setSongCrop(DEFAULT_CROP)}
                          className="px-3.5 py-2 rounded-full border border-white/15 bg-white/10 text-xs font-extrabold text-white hover:bg-white/15 cursor-pointer"
                        >
                          Reset Crop
                        </button>
                        <button
                          type="button"
                          disabled={artworkUploading || !activeSongPreviewImage}
                          onClick={handleApplySongCropNow}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                        >
                          {artworkUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                          {artworkUploading ? `Uploading ${artworkProgress}%` : 'Upload Cropped Artwork & Thumbnails'}
                        </button>
                      </div>
                      {artworkUploading && (
                        <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full bg-[#C8F900] transition-all" style={{ width: `${artworkProgress}%` }} />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Audio File Editor */}
                <div className="bg-[#11111A] rounded-3xl border border-white/10 shadow-sm p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-base font-black text-white">Audio File Editor</h4>
                      <p className="text-xs text-zinc-400">
                        Safely replaces playback and download audio while keeping the existing song record, link, and statistics intact.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={audioUploading}
                      onClick={() => songAudioInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold cursor-pointer"
                    >
                      {audioUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileAudio className="w-4 h-4" />}
                      {audioUploading ? `Uploading ${audioProgress}%` : 'Upload Replacement Audio'}
                    </button>
                    <input
                      ref={songAudioInputRef}
                      type="file"
                      accept="audio/*,.mp3,.mpga,.mp2,.wav,.wave,.bwf,.m4a,.aac,.ogg,.flac"
                      className="hidden"
                      onChange={handleReplaceAudio}
                    />
                  </div>

                  {audioUploading && (
                    <div className="space-y-1">
                      <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full bg-[#C8F900] transition-all" style={{ width: `${audioProgress}%` }} />
                      </div>
                      <p className="text-xs font-semibold text-zinc-300">Uploading audio file… {audioProgress}%</p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-[#151520] border border-white/10">
                      <div className="text-[11px] font-bold uppercase text-zinc-400">Filename</div>
                      <div className="text-xs font-extrabold text-white break-all mt-0.5">
                        {replacementAudioName || extractFilename(songDraft.audioUrl)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#151520] border border-white/10">
                      <div className="text-[11px] font-bold uppercase text-zinc-400">Duration</div>
                      <div className="text-xs font-extrabold text-white mt-0.5">
                        {audioProbeDuration ? formatDuration(audioProbeDuration) : songDraft.duration || 'Unknown'}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#151520] border border-white/10">
                      <div className="text-[11px] font-bold uppercase text-zinc-400">File Size</div>
                      <div className="text-xs font-extrabold text-white mt-0.5">{formatBytes(audioFileSize)}</div>
                    </div>
                  </div>

                  {songDraft.audioUrl ? (
                    <audio
                      controls
                      src={songDraft.audioUrl}
                      className="w-full"
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const d = (e.currentTarget as HTMLAudioElement).duration;
                        if (Number.isFinite(d) && d > 0) setAudioProbeDuration(Math.round(d));
                      }}
                    />
                  ) : (
                    <p className="text-xs text-rose-400 font-semibold">No audio URL found for this song.</p>
                  )}
                </div>
              </div>
            )}

            {/* ARTIST EDITOR */}
            {mode === 'artists' && !showCreateArtist && selectedArtist && artistDraft && (
              <div className="space-y-5">
                <div className="bg-[#11111A] rounded-3xl border border-white/10 shadow-sm p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-[#C8F900]">
                      Artist Profile Editor
                    </div>
                    <h3 className="text-lg font-black text-white break-words">
                      {artistDraft.displayName || 'Artist'}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      UID: <code className="font-mono text-zinc-200">{selectedArtist.uid}</code> · Renaming updates {selectedArtistImpact.songs} song(s), {selectedArtistImpact.albums} album(s), and {selectedArtistImpact.videos} video(s) safely.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPreviewPanel((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#D946EF]/40 text-[#F0ABFC] bg-[#D946EF]/15 hover:bg-[#D946EF]/25 text-xs font-extrabold cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      {showPreviewPanel ? 'Hide Preview' : 'Preview Changes'}
                    </button>
                    {latestArtistVersion && (
                      <button
                        type="button"
                        onClick={() => handleRestoreArtistVersion(latestArtistVersion)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/15 text-white bg-white/10 hover:bg-white/15 text-xs font-extrabold cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Restore Previous Version
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setArtistDraft(buildArtistDraft(selectedArtist));
                        setArtistAvatarFile(null);
                        setArtistCoverFile(null);
                        setInlineFeedback(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/15 text-zinc-300 bg-white/5 hover:bg-white/10 text-xs font-extrabold cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      Cancel
                    </button>
                    {selectedArtist.uid !== firebaseUser?.uid && (
                      confirmDeleteArtistUid === selectedArtist.uid ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingArtistId === selectedArtist.uid}
                            onClick={() => handleDeleteArtist(selectedArtist)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                          >
                            {deletingArtistId === selectedArtist.uid ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteArtistUid(null)}
                            className="px-3 py-2 rounded-full border border-white/15 text-xs font-extrabold text-zinc-300 bg-white/10 hover:bg-white/15 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteArtistUid(selectedArtist.uid)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-rose-400/35 text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 text-xs font-extrabold cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          Delete Artist
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      disabled={saving || artistMediaUploading !== null}
                      onClick={handleSaveArtist}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold shadow-md cursor-pointer"
                    >
                      {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>

                {/* Live Artist Preview */}
                {showPreviewPanel && (
                  <div className="bg-[#11111A] rounded-3xl border border-[#C8F900]/35 shadow-sm overflow-hidden">
                    <div className="aspect-[16/5] max-h-44 w-full bg-[#05050A] overflow-hidden relative">
                      <ImageWithFallback
                        src={activeArtistCoverPreview}
                        alt="Artist cover preview"
                        style={previewImageStyle(artistCoverCrop)}
                        label="Artist Cover Artwork"
                      />
                    </div>
                    <div className="px-5 pb-5 -mt-10 relative flex flex-col sm:flex-row sm:items-end gap-4">
                      <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-[#11111A] shadow-lg bg-[#05050A] shrink-0">
                        <ImageWithFallback
                          src={activeArtistAvatarPreview}
                          alt="Artist avatar preview"
                          style={previewImageStyle(artistAvatarCrop)}
                          label="Avatar"
                        />
                      </div>
                      <div className="flex-1 min-w-0 sm:pt-10">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-xl font-black text-white break-words">
                            {artistDraft.displayName || 'Artist Name'}
                          </h4>
                          {artistDraft.verified && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#C8F900] text-[#05050A]">
                              <ShieldCheck className="w-3.5 h-3.5" /> Verified
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-zinc-400">
                          {artistDraft.username ? `@${artistDraft.username} · ` : ''}
                          {artistDraft.genre || 'Music'} {artistDraft.city ? `· ${artistDraft.city}` : ''}
                          {artistDraft.country ? `, ${artistDraft.country}` : ''}
                        </p>
                        {artistDraft.bio && (
                          <p className="text-sm text-zinc-200 mt-1.5 leading-relaxed">{artistDraft.bio}</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Artist Media Editors */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-[#11111A] rounded-3xl border border-white/10 shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-black text-white">Profile Picture</h4>
                      <button
                        type="button"
                        onClick={() => artistAvatarInputRef.current?.click()}
                        className="px-3.5 py-1.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold cursor-pointer"
                      >
                        Upload Photo
                      </button>
                      <input
                        ref={artistAvatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handlePickArtistMedia('avatar', e)}
                      />
                    </div>
                    <div className="w-28 h-28 mx-auto rounded-full overflow-hidden border border-white/15 bg-[#05050A]">
                      <ImageWithFallback
                        src={activeArtistAvatarPreview}
                        alt="Avatar crop preview"
                        style={previewImageStyle(artistAvatarCrop)}
                      />
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-zinc-300">Zoom ({artistAvatarCrop.zoom.toFixed(2)}×)</span>
                      <input
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.05}
                        value={artistAvatarCrop.zoom}
                        onChange={(e) => setArtistAvatarCrop({ ...artistAvatarCrop, zoom: Number(e.target.value) })}
                        className="w-full accent-[#C8F900]"
                      />
                    </label>
                    {artistMediaUploading === 'avatar' && (
                      <p className="text-xs font-semibold text-[#C8F900]">Uploading photo… {artistMediaProgress}%</p>
                    )}
                  </div>

                  <div className="bg-[#11111A] rounded-3xl border border-white/10 shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-black text-white">Artist Cover Artwork</h4>
                      <button
                        type="button"
                        onClick={() => artistCoverInputRef.current?.click()}
                        className="px-3.5 py-1.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold cursor-pointer"
                      >
                        Upload Cover
                      </button>
                      <input
                        ref={artistCoverInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handlePickArtistMedia('cover', e)}
                      />
                    </div>
                    <div className="aspect-[16/7] w-full rounded-xl overflow-hidden border border-white/15 bg-[#05050A]">
                      <ImageWithFallback
                        src={activeArtistCoverPreview}
                        alt="Cover crop preview"
                        style={previewImageStyle(artistCoverCrop)}
                      />
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-bold text-zinc-300">Zoom ({artistCoverCrop.zoom.toFixed(2)}×)</span>
                      <input
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.05}
                        value={artistCoverCrop.zoom}
                        onChange={(e) => setArtistCoverCrop({ ...artistCoverCrop, zoom: Number(e.target.value) })}
                        className="w-full accent-[#C8F900]"
                      />
                    </label>
                    {artistMediaUploading === 'cover' && (
                      <p className="text-xs font-semibold text-[#C8F900]">Uploading cover… {artistMediaProgress}%</p>
                    )}
                  </div>
                </div>

                {/* Artist Details Form */}
                <div className="bg-[#11111A] rounded-3xl border border-white/10 shadow-sm p-5 space-y-4">
                  <h4 className="text-base font-black text-white">Profile Details & Verification</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Display Name *</span>
                      <input
                        type="text"
                        value={artistDraft.displayName}
                        onChange={(e) => setArtistDraft({ ...artistDraft, displayName: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Username / Slug</span>
                      <input
                        type="text"
                        value={artistDraft.username}
                        placeholder="artist-handle"
                        onChange={(e) => setArtistDraft({ ...artistDraft, username: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Primary Genre</span>
                      <input
                        type="text"
                        value={artistDraft.genre}
                        onChange={(e) => setArtistDraft({ ...artistDraft, genre: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">City</span>
                      <input
                        type="text"
                        value={artistDraft.city}
                        onChange={(e) => setArtistDraft({ ...artistDraft, city: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Country</span>
                      <input
                        type="text"
                        value={artistDraft.country}
                        onChange={(e) => setArtistDraft({ ...artistDraft, country: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Location Label</span>
                      <input
                        type="text"
                        value={artistDraft.location}
                        onChange={(e) => setArtistDraft({ ...artistDraft, location: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Contact Email</span>
                      <input
                        type="email"
                        value={artistDraft.contactEmail}
                        onChange={(e) => setArtistDraft({ ...artistDraft, contactEmail: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Contact Phone</span>
                      <input
                        type="text"
                        value={artistDraft.contactPhone}
                        onChange={(e) => setArtistDraft({ ...artistDraft, contactPhone: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                      />
                    </label>
                  </div>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-zinc-400">Biography</span>
                    <textarea
                      rows={4}
                      value={artistDraft.bio}
                      onChange={(e) => setArtistDraft({ ...artistDraft, bio: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-sm font-medium text-white focus:outline-none focus:border-[#C8F900]"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(['website', 'instagram', 'facebook', 'tiktok', 'twitter', 'spotify'] as const).map((net) => (
                      <label key={net} className="space-y-1 block">
                        <span className="text-xs font-extrabold uppercase text-zinc-400">{net}</span>
                        <input
                          type="url"
                          value={artistDraft.socialLinks?.[net] || ''}
                          placeholder={`https://${net}.com/...`}
                          onChange={(e) =>
                            setArtistDraft({
                              ...artistDraft,
                              socialLinks: { ...artistDraft.socialLinks, [net]: e.target.value },
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-[#151520] border border-white/15 text-xs font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-white/10 bg-[#151520] cursor-pointer">
                      <span className="text-xs font-extrabold text-white">Verified Artist Badge</span>
                      <input
                        type="checkbox"
                        checked={artistDraft.verified}
                        onChange={(e) => setArtistDraft({ ...artistDraft, verified: e.target.checked })}
                        className="w-4 h-4 accent-[#C8F900]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-white/10 bg-[#151520] cursor-pointer">
                      <span className="text-xs font-extrabold text-white">Featured Creator</span>
                      <input
                        type="checkbox"
                        checked={artistDraft.featured}
                        onChange={(e) => setArtistDraft({ ...artistDraft, featured: e.target.checked })}
                        className="w-4 h-4 accent-[#C8F900]"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
