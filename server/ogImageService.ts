import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp, { type OverlayOptions } from 'sharp';

export type ShareContentType =
  | 'home'
  | 'song'
  | 'album'
  | 'playlist'
  | 'video'
  | 'podcast'
  | 'episode'
  | 'artist'
  | 'profile'
  | 'nominee'
  | 'awards'
  | 'post';

export interface OgCardParams {
  type: ShareContentType;
  title: string;
  subtitle?: string;
  description?: string;
  badge?: string;
  brandName?: string;
  domainLabel?: string;
  artworkBuffer?: Buffer | null;
  logoBuffer?: Buffer | null;
  accentColor?: string;
  primaryColor?: string;
  format?: 'jpeg' | 'webp';
  cacheKey?: string;
}

export interface OptimizedImageResult {
  width: number;
  height: number;
  format: string;
  variants: {
    cover1000Jpg: Buffer;
    cover1000Webp: Buffer;
    thumb1280Jpg: Buffer;
    thumb1280Webp: Buffer;
    og1200Jpg: Buffer;
    og1200Webp: Buffer;
    mobile480Jpg: Buffer;
    mobile480Webp: Buffer;
  };
}

interface CacheEntry {
  buffer: Buffer;
  ts: number;
  size: number;
}

const OG_CACHE = new Map<string, CacheEntry>();
const OG_CACHE_MAX_BYTES = 40 * 1024 * 1024;
const OG_CACHE_MAX_ENTRIES = 120;
const OG_CACHE_TTL_MS = 15 * 60_000;
let ogCacheBytes = 0;

function pruneOgCache(): void {
  const now = Date.now();
  for (const [k, v] of OG_CACHE.entries()) {
    if (now - v.ts > OG_CACHE_TTL_MS) {
      ogCacheBytes -= v.size;
      OG_CACHE.delete(k);
    }
  }
  while (OG_CACHE.size > OG_CACHE_MAX_ENTRIES || ogCacheBytes > OG_CACHE_MAX_BYTES) {
    const oldestKey = OG_CACHE.keys().next().value;
    if (!oldestKey) break;
    const entry = OG_CACHE.get(oldestKey);
    if (entry) ogCacheBytes -= entry.size;
    OG_CACHE.delete(oldestKey);
  }
}

export function clearOgImageCache(): number {
  const count = OG_CACHE.size;
  OG_CACHE.clear();
  ogCacheBytes = 0;
  return count;
}

export function getOgImageCacheStats(): { entries: number; bytes: number } {
  pruneOgCache();
  return { entries: OG_CACHE.size, bytes: Math.max(0, ogCacheBytes) };
}

function escapeXml(raw: string): string {
  return (raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const safeWord = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
    if (!current) {
      current = safeWord;
    } else if (`${current} ${safeWord}`.length <= maxCharsPerLine) {
      current = `${current} ${safeWord}`;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = last.length > maxCharsPerLine - 1 ? `${last.slice(0, maxCharsPerLine - 1)}…` : `${last}…`;
        return lines;
      }
      current = safeWord;
    }
  }
  if (current) {
    if (lines.length < maxLines) {
      lines.push(current);
    } else if (lines.length > 0) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] = last.length > maxCharsPerLine - 1 ? `${last.slice(0, maxCharsPerLine - 1)}…` : `${last}…`;
    }
  }
  return lines;
}

function getDefaultBadgeForType(type: ShareContentType): string {
  switch (type) {
    case 'song':
      return 'OFFICIAL MUSIC';
    case 'album':
      return 'OFFICIAL ALBUM';
    case 'playlist':
      return 'OFFICIAL PLAYLIST';
    case 'video':
      return 'OFFICIAL VIDEO';
    case 'podcast':
      return 'PODCAST SHOW';
    case 'episode':
      return 'PODCAST EPISODE';
    case 'artist':
      return 'ARTIST PROFILE';
    case 'profile':
      return 'CREATOR PROFILE';
    case 'nominee':
      return 'LOCAL AWARDS NOMINEE';
    case 'awards':
      return 'ZEDVEVO AWARDS';
    case 'post':
      return 'CREATOR POST';
    case 'home':
    default:
      return 'STREAM • DISCOVER • SHARE';
  }
}

export async function inspectImageDimensions(inputBuffer: Buffer): Promise<{
  width: number;
  height: number;
  format: string;
} | null> {
  try {
    const meta = await sharp(inputBuffer).metadata();
    if (!meta.width || !meta.height) return null;
    return {
      width: meta.width,
      height: meta.height,
      format: meta.format || 'unknown',
    };
  } catch {
    return null;
  }
}

export async function optimizeUploadedImageVariants(inputBuffer: Buffer): Promise<OptimizedImageResult | null> {
  try {
    const base = sharp(inputBuffer, { failOn: 'none' }).rotate();
    const meta = await base.metadata();
    if (!meta.width || !meta.height) return null;

    const makeSquare = (size: number) =>
      sharp(inputBuffer, { failOn: 'none' })
        .rotate()
        .resize(size, size, { fit: 'cover', position: 'attention', withoutEnlargement: false });

    const makeRect = (w: number, h: number) =>
      sharp(inputBuffer, { failOn: 'none' })
        .rotate()
        .resize(w, h, { fit: 'cover', position: 'attention', withoutEnlargement: false });

    const [
      cover1000Jpg,
      cover1000Webp,
      thumb1280Jpg,
      thumb1280Webp,
      og1200Jpg,
      og1200Webp,
      mobile480Jpg,
      mobile480Webp,
    ] = await Promise.all([
      makeSquare(1000).jpeg({ quality: 86, progressive: true }).toBuffer(),
      makeSquare(1000).webp({ quality: 82 }).toBuffer(),
      makeRect(1280, 720).jpeg({ quality: 85, progressive: true }).toBuffer(),
      makeRect(1280, 720).webp({ quality: 82 }).toBuffer(),
      makeRect(1200, 630).jpeg({ quality: 86, progressive: true }).toBuffer(),
      makeRect(1200, 630).webp({ quality: 82 }).toBuffer(),
      makeRect(480, 270).jpeg({ quality: 80, progressive: true }).toBuffer(),
      makeRect(480, 270).webp({ quality: 78 }).toBuffer(),
    ]);

    return {
      width: meta.width,
      height: meta.height,
      format: meta.format || 'jpeg',
      variants: {
        cover1000Jpg,
        cover1000Webp,
        thumb1280Jpg,
        thumb1280Webp,
        og1200Jpg,
        og1200Webp,
        mobile480Jpg,
        mobile480Webp,
      },
    };
  } catch {
    return null;
  }
}

export async function generateBrandedOgCard(params: OgCardParams): Promise<Buffer> {
  const format = params.format === 'webp' ? 'webp' : 'jpeg';
  const cacheId =
    params.cacheKey ||
    crypto
      .createHash('sha1')
      .update(
        JSON.stringify({
          t: params.type,
          title: params.title,
          sub: params.subtitle,
          desc: params.description,
          badge: params.badge,
          brand: params.brandName,
          domain: params.domainLabel,
          accent: params.accentColor,
          artLen: params.artworkBuffer?.length || 0,
          artHead: params.artworkBuffer ? params.artworkBuffer.subarray(0, 64).toString('hex') : '',
          format,
        })
      )
      .digest('hex');

  const hit = OG_CACHE.get(cacheId);
  if (hit && Date.now() - hit.ts < OG_CACHE_TTL_MS) {
    return hit.buffer;
  }

  const WIDTH = 1200;
  const HEIGHT = 630;
  const primary = /^#[0-9a-fA-F]{6}$/.test(params.primaryColor || '') ? params.primaryColor! : '#071B3A';
  const accent = /^#[0-9a-fA-F]{6}$/.test(params.accentColor || '') ? params.accentColor! : '#236BCE';
  const brandName = (params.brandName || 'ZEDVEVO').trim().slice(0, 24).toUpperCase();
  const domainLabel = (params.domainLabel || 'zedvevo.xyz').trim().slice(0, 48);
  const badgeText = (params.badge || getDefaultBadgeForType(params.type)).trim().slice(0, 28).toUpperCase();

  let hasArtwork = false;
  let bgBuffer: Buffer | null = null;
  let cardArtBuffer: Buffer | null = null;
  let logoTileBuffer: Buffer | null = null;

  const isHomeType = params.type === 'home';
  const isWideType = params.type === 'video' || params.type === 'post';
  const artW = isHomeType ? 360 : isWideType ? 540 : 456;
  const artH = isHomeType ? 360 : isWideType ? 340 : 456;
  const artX = isHomeType ? 84 : 64;
  const artY = Math.round((HEIGHT - artH) / 2);
  const artRadius = isHomeType ? 72 : params.type === 'artist' || params.type === 'profile' ? 228 : 28;

  const primaryVisualBuffer = isHomeType
    ? (params.logoBuffer && params.logoBuffer.length >= 64 ? params.logoBuffer : params.artworkBuffer)
    : params.artworkBuffer;

  if (primaryVisualBuffer && primaryVisualBuffer.length >= 64) {
    try {
      if (!isHomeType) {
        bgBuffer = await sharp(primaryVisualBuffer, { failOn: 'none' })
          .rotate()
          .resize(WIDTH, HEIGHT, { fit: 'cover', position: 'attention' })
          .blur(36)
          .modulate({ brightness: 0.36, saturation: 1.25 })
          .toBuffer();
      }

      const maskSvg = Buffer.from(
        `<svg width="${artW}" height="${artH}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${artW}" height="${artH}" rx="${artRadius}" ry="${artRadius}" fill="#ffffff"/></svg>`
      );

      cardArtBuffer = await sharp(primaryVisualBuffer, { failOn: 'none' })
        .rotate()
        .resize(artW, artH, {
          fit: isHomeType ? 'contain' : 'cover',
          position: isHomeType ? 'centre' : 'attention',
          background: { r: 255, g: 255, b: 255, alpha: 0 },
        })
        .composite([{ input: maskSvg, blend: 'dest-in' }])
        .png()
        .toBuffer();
      hasArtwork = true;
    } catch {
      hasArtwork = false;
      bgBuffer = null;
      cardArtBuffer = null;
    }
  }

  // Fallback logo mark if no logoBuffer passed
  if (params.logoBuffer && params.logoBuffer.length >= 64) {
    try {
      const logoMask = Buffer.from(
        `<svg width="44" height="44" xmlns="http://www.w3.org/2000/svg"><rect width="44" height="44" rx="11" fill="#ffffff"/></svg>`
      );
      logoTileBuffer = await sharp(params.logoBuffer, { failOn: 'none' })
        .resize(44, 44, { fit: 'cover' })
        .composite([{ input: logoMask, blend: 'dest-in' }])
        .png()
        .toBuffer();
    } catch {
      logoTileBuffer = null;
    }
  }

  const textX = hasArtwork ? artX + artW + 54 : 84;
  const maxTextWidth = hasArtwork ? WIDTH - textX - 64 : 1032;
  const titleMaxChars = hasArtwork ? 21 : 34;
  const titleFontSize = hasArtwork
    ? (params.title.length > 42 ? 40 : params.title.length > 26 ? 46 : 54)
    : 62;
  const titleLineHeight = Math.round(titleFontSize * 1.15);
  const titleLines = wrapTextLines(params.title || 'Zedvevo', titleMaxChars, 3);

  const subText = (params.subtitle || '').trim();
  const descText = (params.description || '').trim();
  const descLines = wrapTextLines(descText, hasArtwork ? 36 : 58, hasArtwork ? 2 : 2);

  const badgeY = hasArtwork ? Math.max(96, artY + 12) : 168;
  const titleStartY = badgeY + 76;
  const subY = titleStartY + titleLines.length * titleLineHeight + 10;
  const descStartY = subY + (subText ? 44 : 12);

  const badgeWidth = Math.min(maxTextWidth, Math.max(150, badgeText.length * 11.5 + 38));

  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="${textX}" y="${titleStartY + idx * titleLineHeight}" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif" font-size="${titleFontSize}" font-weight="800" fill="#FFFFFF" letter-spacing="-0.5">${escapeXml(line)}</text>`
    )
    .join('');

  const subSvg = subText
    ? `<text x="${textX}" y="${subY}" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif" font-size="27" font-weight="700" fill="#93C5FD">${escapeXml(subText.slice(0, hasArtwork ? 32 : 52))}</text>`
    : '';

  const descSvg = descLines
    .map(
      (line, idx) =>
        `<text x="${textX}" y="${descStartY + idx * 32}" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif" font-size="22" font-weight="400" fill="rgba(226,232,240,0.88)">${escapeXml(line)}</text>`
    )
    .join('');

  const artFrameShadow = hasArtwork
    ? `<rect x="${artX - 4}" y="${artY - 4}" width="${artW + 8}" height="${artH + 8}" rx="${artRadius + 4}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"/>`
    : '';

  const brandIconX = hasArtwork ? textX : 84;
  const brandIconY = hasArtwork ? Math.max(44, HEIGHT - 84) : 74;
  const brandTextX = logoTileBuffer ? brandIconX + 58 : brandIconX;
  const brandFallbackBadge = !logoTileBuffer
    ? `<rect x="${brandIconX}" y="${brandIconY}" width="40" height="40" rx="10" fill="${accent}"/>
       <text x="${brandIconX + 20}" y="${brandIconY + 29}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="900" fill="#FFFFFF">Z</text>`
    : '';

  const domainY = hasArtwork ? HEIGHT - 56 : HEIGHT - 64;
  const dividerY = hasArtwork ? HEIGHT - 96 : HEIGHT - 108;

  const overlaySvg = Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="scrim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${primary}" stop-opacity="${hasArtwork ? '0.68' : '0.98'}"/>
          <stop offset="55%" stop-color="#0B2A59" stop-opacity="${hasArtwork ? '0.78' : '0.96'}"/>
          <stop offset="100%" stop-color="#041024" stop-opacity="${hasArtwork ? '0.90' : '1.0'}"/>
        </linearGradient>
        <radialGradient id="glow" cx="85%" cy="18%" r="55%">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#scrim)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#glow)"/>
      ${artFrameShadow}

      ${
        !hasArtwork
          ? `${brandFallbackBadge}
             <text x="${logoTileBuffer ? brandIconX + 58 : brandIconX + 54}" y="${brandIconY + 30}" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="900" fill="#FFFFFF" letter-spacing="2.2">${escapeXml(brandName)}</text>`
          : ''
      }

      <rect x="${textX}" y="${badgeY}" width="${badgeWidth}" height="38" rx="19" fill="rgba(35,107,206,0.34)" stroke="rgba(147,197,253,0.55)" stroke-width="1.5"/>
      <text x="${textX + 20}" y="${badgeY + 25}" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif" font-size="16" font-weight="800" fill="#DBEAFE" letter-spacing="1.4">${escapeXml(badgeText)}</text>

      ${titleSvg}
      ${subSvg}
      ${descSvg}

      <line x1="${textX}" y1="${dividerY}" x2="${WIDTH - 64}" y2="${dividerY}" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/>
      ${
        hasArtwork
          ? `${brandFallbackBadge}
             <text x="${logoTileBuffer ? brandTextX : brandIconX + 54}" y="${brandIconY + 28}" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="900" fill="#FFFFFF" letter-spacing="2">${escapeXml(brandName)}</text>
             <text x="${WIDTH - 64}" y="${domainY}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="600" fill="#93C5FD">${escapeXml(domainLabel)}</text>`
          : `<text x="${textX}" y="${domainY}" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="700" fill="#93C5FD">${escapeXml(domainLabel)}</text>
             <text x="${WIDTH - 64}" y="${domainY}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="600" fill="rgba(226,232,240,0.75)">Music • Videos • Podcasts • Awards</text>`
      }
    </svg>
  `);

  const layers: OverlayOptions[] = [{ input: overlaySvg, top: 0, left: 0 }];
  if (cardArtBuffer) {
    layers.push({ input: cardArtBuffer, top: artY, left: artX });
  }
  if (logoTileBuffer) {
    layers.push({ input: logoTileBuffer, top: brandIconY, left: brandIconX });
  }

  const baseSharp = bgBuffer
    ? sharp(bgBuffer)
    : sharp({
        create: {
          width: WIDTH,
          height: HEIGHT,
          channels: 4,
          background: primary,
        },
      });

  const pipeline = baseSharp.resize(WIDTH, HEIGHT, { fit: 'cover' }).composite(layers);
  const outputBuffer =
    format === 'webp'
      ? await pipeline.webp({ quality: 84 }).toBuffer()
      : await pipeline.jpeg({ quality: 88, progressive: true, chromaSubsampling: '4:4:4' }).toBuffer();

  OG_CACHE.set(cacheId, { buffer: outputBuffer, ts: Date.now(), size: outputBuffer.length });
  ogCacheBytes += outputBuffer.length;
  pruneOgCache();

  return outputBuffer;
}

export function loadDefaultLogoBuffer(cwd = process.cwd()): Buffer | null {
  const candidates = [
    path.resolve(cwd, 'public/assets/zedvevo-icon-512.png'),
    path.resolve(cwd, 'public/assets/zedvevo-icon-192.png'),
    path.resolve(cwd, 'public/assets/zedvevo-og.png'),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const buf = fs.readFileSync(file);
        if (buf.length > 64) return buf;
      }
    } catch {
      // continue
    }
  }
  return null;
}
