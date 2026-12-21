import React, { useEffect, useMemo, useState } from 'react';
import { Disc3, Film, Music2, User } from 'lucide-react';
import { deriveVariantsFromManagedUrl, toSupabaseCdnUrl } from '../utils/mediaMetadata';

interface SmartImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src?: string;
  mobileSrc?: string;
  fallbackSrc?: string;
  alt: string;
  priority?: boolean;
  youtubeId?: string;
  variant?: 'square' | 'landscape' | 'thumb' | 'hero';
  fallbackLabel?: string;
  fallbackType?: 'music' | 'video' | 'avatar' | 'banner';
  fallbackClassName?: string;
}

const FAILED_URL_TTL_MS = 15_000;
const FAILED_URL_CACHE = new Map<string, number>();

if (typeof window !== 'undefined') {
  window.addEventListener('zedvevo:data-refresh', () => {
    FAILED_URL_CACHE.clear();
  });
}

function isFailedUrlCached(url: string): boolean {
  const ts = FAILED_URL_CACHE.get(url);
  if (!ts) return false;
  if (Date.now() - ts > FAILED_URL_TTL_MS) {
    FAILED_URL_CACHE.delete(url);
    return false;
  }
  return true;
}

function extractYouTubeIdFromThumbUrl(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//);
  return match ? match[1] : null;
}

function pushCandidateWithCdnTwin(list: string[], rawUrl?: string): void {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return;
  const cdnUrl = toSupabaseCdnUrl(trimmed);
  if (cdnUrl && cdnUrl !== trimmed) {
    // Prefer direct Supabase CDN URL first when local host is serverless, keeping original path right behind it
    const isLocalHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    if (isLocalHost) {
      if (!list.includes(trimmed)) list.push(trimmed);
      if (!list.includes(cdnUrl)) list.push(cdnUrl);
    } else {
      if (!list.includes(cdnUrl)) list.push(cdnUrl);
      if (!list.includes(trimmed)) list.push(trimmed);
    }
    return;
  }
  if (!list.includes(trimmed)) {
    list.push(trimmed);
  }
}

function buildCandidateUrls(src?: string, mobileSrc?: string, youtubeId?: string, fallbackSrc?: string): string[] {
  const candidates: string[] = [];
  const trimmed = (src || '').trim();
  const detectedYt = youtubeId || extractYouTubeIdFromThumbUrl(trimmed);

  pushCandidateWithCdnTwin(candidates, trimmed);
  pushCandidateWithCdnTwin(candidates, fallbackSrc);
  pushCandidateWithCdnTwin(candidates, mobileSrc);

  const derived = deriveVariantsFromManagedUrl(trimmed);
  if (derived) {
    pushCandidateWithCdnTwin(candidates, derived.cover1000);
    pushCandidateWithCdnTwin(candidates, derived.og1200);
  }

  if (detectedYt) {
    const ytVariants = [
      `https://i.ytimg.com/vi/${detectedYt}/hqdefault.jpg`,
      `https://i.ytimg.com/vi/${detectedYt}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${detectedYt}/mqdefault.jpg`,
    ];
    for (const variant of ytVariants) {
      if (!candidates.includes(variant)) {
        candidates.push(variant);
      }
    }
  }
  return candidates.filter((u) => !isFailedUrlCached(u));
}

export const SmartImage: React.FC<SmartImageProps> = ({
  src,
  mobileSrc,
  fallbackSrc,
  alt,
  priority = false,
  youtubeId,
  variant,
  fallbackLabel,
  fallbackType = 'music',
  className = '',
  fallbackClassName = '',
  loading,
  decoding,
  referrerPolicy,
  sizes,
  srcSet,
  onLoad,
  onError,
  ...rest
}) => {
  const candidates = useMemo(() => buildCandidateUrls(src, mobileSrc, youtubeId, fallbackSrc), [src, mobileSrc, youtubeId, fallbackSrc]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [disableSrcSet, setDisableSrcSet] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setCandidateIdx(0);
    setDisableSrcSet(false);
    setLoaded(false);
  }, [src, mobileSrc, fallbackSrc, youtubeId]);

  const activeSrc = candidates[candidateIdx] || '';

  const computedResponsiveProps = useMemo(() => {
    if (disableSrcSet) {
      return { srcSet: undefined, sizes: undefined };
    }
    if (srcSet) {
      return { srcSet, sizes };
    }
    if (!activeSrc || candidateIdx > 0 || activeSrc.startsWith('blob:') || activeSrc.startsWith('data:')) {
      return { srcSet: undefined, sizes: undefined };
    }
    const derived = deriveVariantsFromManagedUrl(activeSrc);
    const rawMob = (mobileSrc || derived?.mobile480 || '').trim();
    const mob = (activeSrc.startsWith('https://') ? toSupabaseCdnUrl(rawMob) || rawMob : rawMob).trim();
    if (!mob || mob === activeSrc || isFailedUrlCached(mob)) {
      return { srcSet: undefined, sizes: undefined };
    }
    const isLandscape = variant === 'landscape' || variant === 'hero' || fallbackType === 'video' || fallbackType === 'banner';
    const desktopWidth = variant === 'thumb' ? 480 : isLandscape ? 1280 : 1000;
    const primaryUrl = derived ? (isLandscape ? derived.thumb1280 : derived.cover1000) : activeSrc;
    const defaultSizes =
      sizes ||
      (variant === 'hero'
        ? '(max-width: 640px) 480px, 1280px'
        : variant === 'thumb'
          ? '160px'
          : isLandscape
            ? '(max-width: 640px) 480px, 640px'
            : '(max-width: 640px) 480px, 500px');
    return {
      srcSet: `${mob} 480w, ${primaryUrl} ${desktopWidth}w`,
      sizes: defaultSizes,
    };
  }, [activeSrc, candidateIdx, disableSrcSet, mobileSrc, variant, fallbackType, sizes, srcSet]);

  const initials = useMemo(() => {
    const source = (fallbackLabel || alt || 'Z').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase() || 'Z';
  }, [fallbackLabel, alt]);

  if (!activeSrc) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex items-center justify-center bg-gradient-to-br from-[#041126] via-[#0B254D] to-[#1D5EC2] text-white/95 select-none overflow-hidden ${className} ${fallbackClassName}`}
      >
        {fallbackType === 'avatar' ? (
          <span className="font-extrabold tracking-tight text-base sm:text-xl flex items-center justify-center gap-1">
            {fallbackLabel ? initials : <User className="w-1/2 h-1/2 opacity-80" />}
          </span>
        ) : fallbackType === 'video' ? (
          <Film className="w-6 h-6 opacity-80" />
        ) : fallbackType === 'banner' ? (
          <Disc3 className="w-8 h-8 opacity-75" />
        ) : (
          <Music2 className="w-6 h-6 opacity-80" />
        )}
      </div>
    );
  }

  return (
    <img
      {...rest}
      src={activeSrc}
      srcSet={computedResponsiveProps.srcSet}
      sizes={computedResponsiveProps.sizes}
      alt={alt}
      loading={priority ? 'eager' : loading || 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding={decoding || 'async'}
      referrerPolicy={referrerPolicy || 'no-referrer'}
      onLoad={(e) => {
        FAILED_URL_CACHE.delete(activeSrc);
        setLoaded(true);
        if (onLoad) onLoad(e);
      }}
      onError={(e) => {
        if (computedResponsiveProps.srcSet && !disableSrcSet) {
          setDisableSrcSet(true);
          return;
        }
        FAILED_URL_CACHE.set(activeSrc, Date.now());
        if (candidateIdx + 1 < candidates.length) {
          setCandidateIdx((prev) => prev + 1);
        } else {
          setCandidateIdx(candidates.length);
        }
        if (onError) onError(e);
      }}
      className={`${className} transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-95'}`}
    />
  );
};

