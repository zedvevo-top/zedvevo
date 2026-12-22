import { MusicTrack, ThumbnailVariants, VideoItem } from '../types';
import { getSupabasePublicMediaUrl, SUPABASE_MEDIA_BUCKET } from '../lib/supabase';

const MANAGED_VARIANT_REGEX = new RegExp(
  `^(.+?(?:\\/uploads\\/|\\/storage\\/v1\\/object\\/public\\/${SUPABASE_MEDIA_BUCKET}\\/)mv_[a-zA-Z0-9_-]+)_(cover1000|thumb1280|og1200|mob480)\\.(jpg|jpeg|png|webp)(\\?.*)?$`,
  'i'
);
const SIMPLE_MANAGED_REGEX = /^(\/uploads\/mv_[a-zA-Z0-9_-]+)_(cover1000|thumb1280|og1200|mob480)\.(jpg|jpeg|png|webp)(\?.*)?$/i;

export function toSupabaseCdnUrl(url?: string | null): string | null {
  const raw = (url || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/uploads/')) {
    const clean = raw.slice('/uploads/'.length).split('?')[0].split('#')[0];
    if (!clean) return null;
    return getSupabasePublicMediaUrl(clean);
  }
  return null;
}

export function isZedvevoHostedMediaUrl(url?: string | null): boolean {
  const raw = (url || '').trim();
  if (!raw) return false;
  if (raw.startsWith('/uploads/')) return true;
  if (/\/storage\/v1\/object\/(?:public|sign)\//i.test(raw)) return true;
  if (raw.includes(`/storage/v1/object/public/${SUPABASE_MEDIA_BUCKET}/`)) return true;
  return false;
}

export function makeMediaSlug(title: string, id: string): string {
  const clean = (title || 'release')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${clean || 'release'}-${id.slice(-8)}`;
}

export function deriveVariantsFromManagedUrl(url?: string | null): ThumbnailVariants | null {
  const raw = (url || '').trim();
  if (!raw) return null;
  const match = raw.match(SIMPLE_MANAGED_REGEX) || raw.match(MANAGED_VARIANT_REGEX);
  if (!match) return null;
  const prefix = match[1];
  const ext = match[3] || 'jpg';
  const qs = match[4] || '';
  return {
    cover1000: `${prefix}_cover1000.${ext}${qs}`,
    thumb1280: `${prefix}_thumb1280.${ext}${qs}`,
    og1200: `${prefix}_og1200.${ext}${qs}`,
    mobile480: `${prefix}_mob480.${ext}${qs}`,
  };
}

export function resolveTrackArtwork(track: Partial<MusicTrack> & { coverUrl?: string }): {
  cover1000: string;
  thumb1280: string;
  og1200: string;
  mobile480: string;
  alt: string;
} {
  const primaryCover = (track.coverUrl || track.originalCoverUrl || '').trim();
  const derived = deriveVariantsFromManagedUrl(primaryCover);
  const v = track.thumbnailVariants || {};
  const cover1000 = primaryCover || v.cover1000 || derived?.cover1000 || '';
  const thumb1280 = v.thumb1280 || derived?.thumb1280 || cover1000;
  const og1200 = track.ogImageUrl || v.og1200 || derived?.og1200 || cover1000;
  const mobile480 = track.mobileThumbnailUrl || v.mobile480 || derived?.mobile480 || cover1000;
  const alt =
    track.imageAlt ||
    `${track.title || 'Track'} by ${track.artistName || 'Zedvevo Artist'} cover artwork`;
  return { cover1000, thumb1280, og1200, mobile480, alt };
}

export function resolveVideoArtwork(video: Partial<VideoItem> & { thumbnailUrl?: string; youtubeId?: string }): {
  thumb1280: string;
  cover1000: string;
  og1200: string;
  mobile480: string;
  alt: string;
} {
  const derived = deriveVariantsFromManagedUrl(video.thumbnailUrl);
  const v = video.thumbnailVariants || {};
  const ytFallback = video.youtubeId ? `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg` : '';
  const baseThumb = video.thumbnailUrl || ytFallback;
  const thumb1280 = v.thumb1280 || derived?.thumb1280 || baseThumb;
  const cover1000 = v.cover1000 || derived?.cover1000 || thumb1280;
  const og1200 = video.ogImageUrl || v.og1200 || derived?.og1200 || thumb1280;
  const mobile480 =
    video.mobileThumbnailUrl ||
    v.mobile480 ||
    derived?.mobile480 ||
    (video.youtubeId && !derived ? `https://i.ytimg.com/vi/${video.youtubeId}/mqdefault.jpg` : thumb1280);
  const alt =
    video.imageAlt ||
    `${video.title || 'Video'} by ${video.artistName || video.channelName || 'Zedvevo Videos'} video thumbnail`;
  return { thumb1280, cover1000, og1200, mobile480, alt };
}

export function buildSongMetadataFields(params: {
  id: string;
  slug?: string;
  title: string;
  artistName: string;
  genre?: string;
  description?: string;
  coverUrl: string;
  ogImageUrl?: string;
  mobileThumbnailUrl?: string;
  thumbnailVariants?: ThumbnailVariants;
}) {
  const cleanTitle = params.title.trim();
  const cleanArtist = params.artistName.trim() || 'Zedvevo Artist';
  const cleanGenre = (params.genre || 'Music').trim();
  const slug = params.slug || makeMediaSlug(cleanTitle, params.id);
  const derived = deriveVariantsFromManagedUrl(params.coverUrl);
  const variants: ThumbnailVariants | undefined = params.thumbnailVariants || derived || undefined;
  const ogImageUrl = params.ogImageUrl || variants?.og1200 || params.coverUrl;
  const mobileThumbnailUrl = params.mobileThumbnailUrl || variants?.mobile480 || params.coverUrl;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zedvevo.xyz';
  const publicUrl = `${origin}/song/${slug}`;
  const imageAlt = `${cleanTitle} by ${cleanArtist} (${cleanGenre}) — Cover Artwork`;
  const seoTitle = `${cleanTitle} – ${cleanArtist} | Listen on Zedvevo`;
  const rawDesc = (params.description || '').trim();
  const seoDescription = (
    rawDesc || `Stream and download "${cleanTitle}" by ${cleanArtist} (${cleanGenre}) on Zedvevo.`
  ).slice(0, 280);

  return {
    slug,
    mediaType: 'song' as const,
    ogImageUrl,
    mobileThumbnailUrl,
    thumbnailVariants: variants,
    imageAlt,
    seoTitle,
    seoDescription,
    publicUrl,
  };
}

export function buildVideoMetadataFields(params: {
  id: string;
  slug?: string;
  title: string;
  artistName: string;
  category?: string;
  description?: string;
  thumbnailUrl: string;
  ogImageUrl?: string;
  mobileThumbnailUrl?: string;
  thumbnailVariants?: ThumbnailVariants;
}) {
  const cleanTitle = params.title.trim();
  const cleanArtist = params.artistName.trim() || 'Zedvevo Videos';
  const cleanCat = (params.category || 'music').trim();
  const slug = params.slug || makeMediaSlug(cleanTitle, params.id);
  const derived = deriveVariantsFromManagedUrl(params.thumbnailUrl);
  const variants: ThumbnailVariants | undefined = params.thumbnailVariants || derived || undefined;
  const ogImageUrl = params.ogImageUrl || variants?.og1200 || params.thumbnailUrl;
  const mobileThumbnailUrl = params.mobileThumbnailUrl || variants?.mobile480 || params.thumbnailUrl;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zedvevo.xyz';
  const publicUrl = `${origin}/video/${slug}`;
  const imageAlt = `${cleanTitle} by ${cleanArtist} (${cleanCat} video) — Thumbnail`;
  const seoTitle = `${cleanTitle} – ${cleanArtist} | Watch on Zedvevo Videos`;
  const rawDesc = (params.description || '').trim();
  const seoDescription = (
    rawDesc || `Watch "${cleanTitle}" by ${cleanArtist} on Zedvevo Videos.`
  ).slice(0, 280);

  return {
    slug,
    mediaType: 'video' as const,
    ogImageUrl,
    mobileThumbnailUrl,
    thumbnailVariants: variants,
    imageAlt,
    seoTitle,
    seoDescription,
    publicUrl,
  };
}

function drawCoverImageToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number
) {
  const srcRatio = srcW / Math.max(1, srcH);
  const destRatio = destW / Math.max(1, destH);
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcRatio > destRatio) {
    sw = srcH * destRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / destRatio;
    sy = (srcH - sh) / 2;
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, destW, destH);
}

/**
 * Extracts a crisp, non-black frame from a user-selected video file on the client
 * for instant UI preview + 1280x720 thumbnail upload when no custom thumbnail is chosen.
 */
export async function extractVideoThumbnailFile(
  videoFile: File,
  titleHint?: string
): Promise<File | null> {
  if (typeof document === 'undefined' || !videoFile) return null;
  const objectUrl = URL.createObjectURL(videoFile);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 6500);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('video load failed'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const seekPoints = duration > 2 ? [Math.min(duration * 0.22, 6), 1.0, 0.2] : [0.25, 0.05];

    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    let bestBlob: Blob | null = null;
    for (const targetSec of seekPoints) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 2200);
        const onSeeked = () => {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        try {
          video.currentTime = Math.max(0, Math.min(targetSec, Math.max(0, duration - 0.1)));
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      if (vw < 16 || vh < 16) continue;

      drawCoverImageToCanvas(ctx, video, vw, vh, 1280, 720);

      // Brightness check so we don't pick an intro black frame
      const sample = ctx.getImageData(0, 0, 128, 72).data;
      let lumSum = 0;
      for (let i = 0; i < sample.length; i += 16) {
        lumSum += (sample[i] + sample[i + 1] + sample[i + 2]) / 3;
      }
      const avgLum = lumSum / Math.max(1, sample.length / 16);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (blob && blob.size > 0) {
        bestBlob = blob;
        if (avgLum > 16) break;
      }
    }

    if (!bestBlob) return null;
    const base = (titleHint || videoFile.name.replace(/\.[^/.]+$/, '') || 'video-thumb')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40);
    return new File([bestBlob], `${base}-thumb.jpg`, { type: 'image/jpeg' });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Generates clean 1000x1000 studio cover artwork on the client when an artist
 * publishes a song without choosing a custom cover image.
 */
export async function generateDefaultSongCoverFile(
  title: string,
  artistName: string,
  genre?: string
): Promise<File | null> {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 1000;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const grad = ctx.createLinearGradient(0, 0, 1000, 1000);
    grad.addColorStop(0, '#041126');
    grad.addColorStop(0.55, '#0B254D');
    grad.addColorStop(1, '#1D5EC2');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1000, 1000);

    // Subtle geometric studio vinyl rings
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 3;
    for (const r of [180, 260, 340, 420]) {
      ctx.beginPath();
      ctx.arc(500, 430, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Center disc emblem
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(500, 430, 110, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#60A5FA';
    ctx.font = 'bold 28px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((genre || 'ZEDVEVO AUDIO').toUpperCase(), 500, 120);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 54px Inter, system-ui, sans-serif';
    const cleanTitle = (title || 'Untitled Track').trim().slice(0, 28);
    ctx.fillText(cleanTitle, 500, 740, 840);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 34px Inter, system-ui, sans-serif';
    ctx.fillText((artistName || 'Zedvevo Artist').trim().slice(0, 32), 500, 805, 800);

    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = 'bold 22px Inter, system-ui, sans-serif';
    ctx.fillText('ZEDVEVO', 500, 920);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return null;
    const slug = (title || 'cover').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    return new File([blob], `${slug || 'cover'}-artwork.jpg`, { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

export type ImageResizePreset =
  | 'song_cover'
  | 'video_thumb'
  | 'website_icon'
  | 'logo'
  | 'banner'
  | 'avatar';

/**
 * Automatically resizes & crops (without distortion) any uploaded JPG/PNG/WebP/SVG
 * to exact platform preset dimensions before upload and preview.
 */
export async function resizeImageToPreset(
  file: File,
  preset: ImageResizePreset
): Promise<File> {
  if (typeof document === 'undefined' || !file) return file;
  const lower = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/x-icon' || mime === 'image/vnd.microsoft.icon' || lower.endsWith('.ico')) {
    // Let native .ico pass through if browser cannot decode cleanly, otherwise attempt decode below
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return file;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    let outMime: 'image/jpeg' | 'image/png' = 'image/jpeg';
    let quality = 0.92;
    let ext = '.jpg';

    if (preset === 'website_icon') {
      canvas.width = 512;
      canvas.height = 512;
      outMime = 'image/png';
      ext = '.png';
      drawCoverImageToCanvas(ctx, img, srcW, srcH, 512, 512);
    } else if (preset === 'logo') {
      const maxW = 640;
      const maxH = 240;
      const scale = Math.min(maxW / srcW, maxH / srcH, 1);
      const dw = Math.max(64, Math.round(srcW * scale));
      const dh = Math.max(32, Math.round(srcH * scale));
      canvas.width = dw;
      canvas.height = dh;
      outMime = 'image/png';
      ext = '.png';
      ctx.drawImage(img, 0, 0, dw, dh);
    } else if (preset === 'song_cover') {
      canvas.width = 1000;
      canvas.height = 1000;
      drawCoverImageToCanvas(ctx, img, srcW, srcH, 1000, 1000);
    } else if (preset === 'video_thumb') {
      canvas.width = 1280;
      canvas.height = 720;
      drawCoverImageToCanvas(ctx, img, srcW, srcH, 1280, 720);
    } else if (preset === 'banner') {
      canvas.width = 1200;
      canvas.height = 630;
      drawCoverImageToCanvas(ctx, img, srcW, srcH, 1200, 630);
    } else {
      canvas.width = 512;
      canvas.height = 512;
      drawCoverImageToCanvas(ctx, img, srcW, srcH, 512, 512);
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outMime, quality)
    );
    if (!blob || blob.size < 64) return file;
    const baseName = (file.name.replace(/\.[^/.]+$/, '') || preset)
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .slice(0, 40);
    return new File([blob], `${baseName}-${preset}${ext}`, { type: outMime });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
