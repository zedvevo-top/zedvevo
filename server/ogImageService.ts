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
  secondary?: string;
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

const OG_DESIGN_VERSION = 'v3-blue3d';
const OG_CACHE = new Map<string, CacheEntry>();
const OG_CACHE_MAX_BYTES = 40 * 1024 * 1024;
const OG_CACHE_MAX_ENTRIES = 160;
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

/**
 * Conservative pixel-width estimator for Noto Sans in librsvg so text never clips off the right edge.
 */
function estimateTextWidthPx(text: string, fontSize: number, isBold: boolean): number {
  let widthUnits = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') widthUnits += 0.28;
    else if (/[ilI1j.,:;!'|()\[\]`]/.test(ch)) widthUnits += 0.31;
    else if (/[ftkr\-–—]/.test(ch)) widthUnits += 0.42;
    else if (/[mwMW@%#&]/.test(ch)) widthUnits += 0.88;
    else if (/[A-Z]/.test(ch)) widthUnits += 0.72;
    else if (/[0-9]/.test(ch)) widthUnits += 0.62;
    else if (/[a-z]/.test(ch)) widthUnits += 0.56;
    else if (ch === '…') widthUnits += 0.82;
    else widthUnits += 0.64;
  }
  const boldFactor = isBold ? 1.07 : 1.0;
  return widthUnits * fontSize * boldFactor;
}

/**
 * Tokenize string so long hyphenated/slashed titles (e.g. "Chamzy Kay-Champagne") break gracefully.
 */
function tokenizeForWrap(raw: string): string[] {
  const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawWords = cleaned.split(' ');
  const tokens: string[] = [];
  for (const w of rawWords) {
    if (w.length > 14 && /[-_/]/.test(w)) {
      const parts = w.split(/([-_/])/).filter(Boolean);
      let cur = '';
      for (const p of parts) {
        if (p === '-' || p === '_' || p === '/') {
          cur += p;
          tokens.push(cur);
          cur = '';
        } else if (cur) {
          tokens.push(cur);
          cur = p;
        } else {
          cur = p;
        }
      }
      if (cur) tokens.push(cur);
    } else {
      tokens.push(w);
    }
  }
  return tokens;
}

function truncateToWidthPx(text: string, maxWidthPx: number, fontSize: number, isBold: boolean): string {
  const clean = text.trim();
  if (estimateTextWidthPx(clean, fontSize, isBold) <= maxWidthPx) return clean;
  let out = clean;
  while (out.length > 1 && estimateTextWidthPx(`${out.trimEnd()}…`, fontSize, isBold) > maxWidthPx) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}

function wrapTextByWidthPx(
  text: string,
  maxWidthPx: number,
  fontSize: number,
  maxLines: number,
  isBold: boolean
): { lines: string[]; overflowed: boolean } {
  const tokens = tokenizeForWrap(text);
  if (tokens.length === 0) return { lines: [], overflowed: false };

  const lines: string[] = [];
  let current = '';
  let overflowed = false;

  const joinTokens = (left: string, right: string) => {
    if (!left) return right;
    if (/[-_/]$/.test(left)) return `${left}${right}`;
    return `${left} ${right}`;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const candidate = joinTokens(current, tok);
    if (!current) {
      if (estimateTextWidthPx(tok, fontSize, isBold) > maxWidthPx) {
        lines.push(truncateToWidthPx(tok, maxWidthPx, fontSize, isBold));
        overflowed = true;
        if (lines.length >= maxLines) {
          return { lines: lines.slice(0, maxLines), overflowed: true };
        }
      } else {
        current = tok;
      }
    } else if (estimateTextWidthPx(candidate, fontSize, isBold) <= maxWidthPx) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        lines[maxLines - 1] = truncateToWidthPx(`${lines[maxLines - 1]}…`, maxWidthPx, fontSize, isBold);
        return { lines, overflowed: true };
      }
      if (estimateTextWidthPx(tok, fontSize, isBold) > maxWidthPx) {
        lines.push(truncateToWidthPx(tok, maxWidthPx, fontSize, isBold));
        overflowed = true;
        current = '';
        if (lines.length >= maxLines) {
          return { lines: lines.slice(0, maxLines), overflowed: true };
        }
      } else {
        current = tok;
      }
    }
  }

  if (current) {
    if (lines.length < maxLines) {
      lines.push(current);
    } else {
      lines[maxLines - 1] = truncateToWidthPx(`${lines[maxLines - 1]}…`, maxWidthPx, fontSize, isBold);
      overflowed = true;
    }
  }

  return { lines, overflowed };
}

function pickOptimalTitleLayout(
  title: string,
  maxWidthPx: number,
  sizes: number[],
  maxLines: number
): { fontSize: number; lines: string[] } {
  const clean = (title || 'Zedvevo').replace(/\s+/g, ' ').trim();
  for (const size of sizes) {
    const wrapped = wrapTextByWidthPx(clean, maxWidthPx, size, maxLines, true);
    if (!wrapped.overflowed && wrapped.lines.length <= maxLines) {
      return { fontSize: size, lines: wrapped.lines };
    }
  }
  const smallest = sizes[sizes.length - 1];
  return {
    fontSize: smallest,
    lines: wrapTextByWidthPx(clean, maxWidthPx, smallest, maxLines, true).lines,
  };
}

function getTypeLabel(type: ShareContentType): string {
  switch (type) {
    case 'song':
      return 'SONG';
    case 'album':
      return 'ALBUM';
    case 'playlist':
      return 'PLAYLIST';
    case 'video':
      return 'VIDEO';
    case 'podcast':
      return 'PODCAST';
    case 'episode':
      return 'PODCAST EPISODE';
    case 'artist':
      return 'ARTIST';
    case 'profile':
      return 'PROFILE';
    case 'nominee':
      return 'LOCAL AWARDS NOMINEE';
    case 'awards':
      return 'LOCAL AWARDS';
    case 'post':
      return 'FEED POST';
    case 'home':
    default:
      return 'OFFICIAL PLATFORM';
  }
}

function buildVisualizerBarsSvg(
  startX: number,
  baselineY: number,
  width: number,
  maxHeight: number,
  barCount: number,
  seedKey: string
): string {
  // Deterministic rhythmic music waveform pattern seeded by content key so each card feels alive & unique
  const hash = crypto.createHash('sha1').update(seedKey || 'zedvevo').digest();
  const gap = 5;
  const barW = Math.max(4, Math.floor((width - gap * (barCount - 1)) / barCount));
  const bars: string[] = [];

  for (let i = 0; i < barCount; i++) {
    const progress = i / Math.max(1, barCount - 1);
    const envelope = Math.sin(progress * Math.PI); // gentle peak toward middle
    const seedByte = hash[i % hash.length] / 255;
    const harmonic = 0.5 + 0.5 * Math.sin(i * 0.72 + (hash[0] || 0) * 0.05);
    const height = Math.max(
      7,
      Math.round(maxHeight * (0.18 + 0.82 * envelope * (0.45 * seedByte + 0.55 * harmonic)))
    );
    const x = startX + i * (barW + gap);
    const y = baselineY - height;
    const reflectH = Math.max(4, Math.round(height * 0.34));
    const opacity = (0.45 + 0.5 * envelope).toFixed(2);
    bars.push(
      `<rect x="${x}" y="${y}" width="${barW}" height="${height}" rx="${Math.round(barW / 2)}" fill="url(#vizBarGrad)" opacity="${opacity}"/>`,
      `<rect x="${x}" y="${baselineY + 4}" width="${barW}" height="${reflectH}" rx="${Math.round(barW / 2)}" fill="url(#vizReflectGrad)" opacity="${(Number(opacity) * 0.38).toFixed(2)}"/>`
    );
  }
  return bars.join('');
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
  const artHash = params.artworkBuffer
    ? crypto.createHash('sha1').update(params.artworkBuffer).digest('hex').slice(0, 12)
    : 'none';
  const cacheId = crypto
    .createHash('sha1')
    .update(
      JSON.stringify({
        v: OG_DESIGN_VERSION,
        k: params.cacheKey || '',
        t: params.type,
        title: params.title,
        sub: params.subtitle || '',
        sec: params.secondary || '',
        brand: params.brandName || '',
        domain: params.domainLabel || '',
        primary: params.primaryColor || '',
        accent: params.accentColor || '',
        art: artHash,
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
  const brandName = (params.brandName || 'ZEDVEVO').trim().slice(0, 24).toUpperCase();
  const domainLabel = (params.domainLabel || 'zedvevo.xyz').trim().slice(0, 48);
  const typeLabel = getTypeLabel(params.type);
  const isHomeType = params.type === 'home';

  // Choose artwork buffer (content artwork always takes priority on non-home cards)
  const primaryVisualBuffer = isHomeType
    ? (params.logoBuffer && params.logoBuffer.length >= 64 ? params.logoBuffer : params.artworkBuffer)
    : (params.artworkBuffer && params.artworkBuffer.length >= 64 ? params.artworkBuffer : null);

  // Detect natural aspect ratio so square covers, portrait nominee photos, and wide videos fit beautifully
  let artAspect = 1;
  if (primaryVisualBuffer) {
    try {
      const m = await sharp(primaryVisualBuffer, { failOn: 'none' }).rotate().metadata();
      if (m.width && m.height) {
        artAspect = m.width / m.height;
      }
    } catch {
      artAspect = 1;
    }
  }

  const isLandscapeVisual =
    !isHomeType &&
    (params.type === 'video' ||
      params.type === 'awards' ||
      (params.type === 'post' && artAspect > 1.22) ||
      artAspect > 1.38);

  const artW = isHomeType ? 390 : isLandscapeVisual ? 512 : 464;
  const artH = isHomeType ? 390 : isLandscapeVisual ? 348 : 464;
  const artX = isHomeType ? 92 : 66;
  const artY = Math.round((HEIGHT - artH) / 2) - 4;
  const artRadius = isHomeType ? 64 : params.type === 'profile' || params.type === 'artist' ? 38 : 30;

  let hasArtwork = false;
  let cardArtBuffer: Buffer | null = null;
  let cardReflectionBuffer: Buffer | null = null;
  let artGlowBuffer: Buffer | null = null;
  let artShadowBuffer: Buffer | null = null;
  let logoTileBuffer: Buffer | null = null;

  if (primaryVisualBuffer) {
    try {
      let preparedArtBuffer = primaryVisualBuffer;
      // Safely strip baked-in black letterbox bars from 4:3 YouTube thumbnails (e.g. hqdefault.jpg)
      if (params.type === 'video') {
        try {
          const origMeta = await sharp(primaryVisualBuffer, { failOn: 'none' }).rotate().metadata();
          const trimmed = await sharp(primaryVisualBuffer, { failOn: 'none' })
            .rotate()
            .trim({ background: { r: 0, g: 0, b: 0 }, threshold: 18 })
            .toBuffer({ resolveWithObject: true });
          if (
            origMeta.width &&
            origMeta.height &&
            trimmed.info.width >= origMeta.width * 0.75 &&
            trimmed.info.height >= origMeta.height * 0.52 &&
            trimmed.info.height < origMeta.height * 0.94
          ) {
            preparedArtBuffer = trimmed.data;
          }
        } catch {
          preparedArtBuffer = primaryVisualBuffer;
        }
      }

      const maskSvg = Buffer.from(
        `<svg width="${artW}" height="${artH}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${artW}" height="${artH}" rx="${artRadius}" ry="${artRadius}" fill="#ffffff"/></svg>`
      );
      const sheenSvg = Buffer.from(
        `<svg width="${artW}" height="${artH}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="glassSheen" x1="0%" y1="0%" x2="100%" y2="80%">
              <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.14"/>
              <stop offset="28%" stop-color="#FFFFFF" stop-opacity="0.03"/>
              <stop offset="100%" stop-color="#020B1C" stop-opacity="0.0"/>
            </linearGradient>
          </defs>
          <rect width="${artW}" height="${artH}" rx="${artRadius}" ry="${artRadius}" fill="url(#glassSheen)"/>
        </svg>`
      );

      cardArtBuffer = await sharp(preparedArtBuffer, { failOn: 'none' })
        .rotate()
        .resize(artW, artH, {
          fit: isHomeType ? 'contain' : 'cover',
          position: params.type === 'nominee' || params.type === 'profile' || params.type === 'artist' ? 'top' : 'centre',
          background: { r: 7, g: 27, b: 58, alpha: 1 },
        })
        .composite([
          { input: sheenSvg, blend: 'over' },
          { input: maskSvg, blend: 'dest-in' },
        ])
        .png()
        .toBuffer();

      // Subtle glossy floor reflection directly below the floating 3D artwork frame (mirroring the true bottom edge)
      const reflH = Math.min(72, Math.max(0, HEIGHT - (artY + artH + 8)));
      if (reflH >= 24) {
        const reflFadeSvg = Buffer.from(
          `<svg width="${artW}" height="${reflH}" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="rf" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.22"/>
                <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <rect width="${artW}" height="${reflH}" rx="12" ry="12" fill="url(#rf)"/>
          </svg>`
        );
        const bottomStrip = await sharp(cardArtBuffer)
          .extract({ left: 0, top: Math.max(0, artH - reflH), width: artW, height: reflH })
          .png()
          .toBuffer();
        cardReflectionBuffer = await sharp(bottomStrip)
          .flip()
          .blur(2.5)
          .composite([{ input: reflFadeSvg, blend: 'dest-in' }])
          .png()
          .toBuffer();
      }

      // 3D electric-blue halo glow behind artwork frame
      const glowPad = 56;
      const glowW = artW + glowPad * 2;
      const glowH = artH + glowPad * 2;
      const rawGlowSvg = Buffer.from(
        `<svg width="${glowW}" height="${glowH}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="g3d" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#22D3EE" stop-opacity="0.62"/>
              <stop offset="50%" stop-color="#2563EB" stop-opacity="0.58"/>
              <stop offset="100%" stop-color="#0EA5E9" stop-opacity="0.45"/>
            </linearGradient>
          </defs>
          <rect x="${glowPad - 6}" y="${glowPad - 6}" width="${artW + 12}" height="${artH + 12}" rx="${artRadius + 8}" fill="url(#g3d)"/>
        </svg>`
      );
      artGlowBuffer = await sharp(rawGlowSvg).blur(26).png().toBuffer();

      // Grounded 3D drop shadow
      const rawShadowSvg = Buffer.from(
        `<svg width="${glowW}" height="${glowH}" xmlns="http://www.w3.org/2000/svg">
          <rect x="${glowPad + 6}" y="${glowPad + 16}" width="${artW}" height="${artH}" rx="${artRadius}" fill="rgba(0,4,14,0.86)"/>
        </svg>`
      );
      artShadowBuffer = await sharp(rawShadowSvg).blur(18).png().toBuffer();

      hasArtwork = true;
    } catch {
      hasArtwork = false;
      cardArtBuffer = null;
      cardReflectionBuffer = null;
      artGlowBuffer = null;
      artShadowBuffer = null;
    }
  }

  // Crisp small Zedvevo logo tile for top-right branding
  const logoSize = hasArtwork ? 46 : 56;
  const logoRadius = hasArtwork ? 13 : 16;
  if (params.logoBuffer && params.logoBuffer.length >= 64) {
    try {
      const logoMask = Buffer.from(
        `<svg width="${logoSize}" height="${logoSize}" xmlns="http://www.w3.org/2000/svg"><rect width="${logoSize}" height="${logoSize}" rx="${logoRadius}" ry="${logoRadius}" fill="#ffffff"/></svg>`
      );
      logoTileBuffer = await sharp(params.logoBuffer, { failOn: 'none' })
        .resize(logoSize, logoSize, { fit: 'cover' })
        .composite([{ input: logoMask, blend: 'dest-in' }])
        .png()
        .toBuffer();
    } catch {
      logoTileBuffer = null;
    }
  }

  // Right-side content zone coordinates
  const rightX = hasArtwork ? artX + artW + 58 : 88;
  const rightMaxW = hasArtwork ? WIDTH - rightX - 62 : WIDTH - 176;

  // TOP: Small Zedvevo Logo (never overpowering content info)
  const logoX = rightX;
  const logoY = hasArtwork ? 82 : 112;
  const wordmarkX = logoX + logoSize + 14;
  const wordmarkY = logoY + (hasArtwork ? 32 : 39);

  // Split "ZEDVEVO" cleanly into white "ZED" + cyan "VEVO" for official branding
  const brandSvgMarkup =
    brandName === 'ZEDVEVO'
      ? `ZED<tspan fill="#22D3EE">VEVO</tspan>`
      : escapeXml(brandName);

  // Eyebrow content-type label beside/under logo (subtle, zero chunky pill)
  const eyebrowY = logoY + logoSize + 40;

  // MIDDLE: Title (bold WHITE) + Subtitle (vivid CYAN)
  const titleFontChoices = hasArtwork
    ? isLandscapeVisual
      ? [48, 42, 37, 33, 29]
      : [56, 49, 43, 38, 33]
    : [64, 56, 48, 42];
  const { fontSize: titleFontSize, lines: titleLines } = pickOptimalTitleLayout(
    params.title || 'Zedvevo',
    rightMaxW,
    titleFontChoices,
    3
  );
  const titleLineH = Math.round(titleFontSize * 1.16);

  const subRaw = (params.subtitle || '').replace(/\s+/g, ' ').trim();
  const subFontSize = hasArtwork ? 29 : 32;
  const subLineH = Math.round(subFontSize * 1.24);
  const subWrapped = subRaw
    ? wrapTextByWidthPx(subRaw, rightMaxW, subFontSize, 2, true)
    : { lines: [], overflowed: false };

  const secondaryRaw = (params.secondary || '').replace(/\s+/g, ' ').trim();
  const secondaryText = secondaryRaw
    ? truncateToWidthPx(secondaryRaw, rightMaxW, 20, false)
    : '';

  // Vertically balance title + subtitle + accent + secondary in the middle zone (between eyebrow and bottom visualizer)
  const middleTop = eyebrowY + 28;
  const middleBottom = HEIGHT - 140;
  const totalBlockH =
    titleLines.length * titleLineH +
    (subWrapped.lines.length > 0 ? 18 + subWrapped.lines.length * subLineH : 0) +
    (secondaryText ? 26 + 24 : 18);
  const titleStartY = Math.max(
    middleTop + titleFontSize * 0.85,
    Math.round(middleTop + (middleBottom - middleTop - totalBlockH) / 2 + titleFontSize * 0.82)
  );
  const lastTitleBaselineY = titleStartY + (titleLines.length - 1) * titleLineH;
  const subStartY = lastTitleBaselineY + Math.round(titleLineH * 0.42) + subFontSize + 6;
  const dividerY = subWrapped.lines.length > 0
    ? subStartY + (subWrapped.lines.length - 1) * subLineH + 24
    : lastTitleBaselineY + 30;
  const secondaryY = dividerY + 32;

  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="${rightX}" y="${titleStartY + idx * titleLineH}" font-family="Noto Sans, Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="${titleFontSize}" font-weight="700" fill="#FFFFFF" letter-spacing="-0.6">${escapeXml(line)}</text>`
    )
    .join('');

  const subSvg = subWrapped.lines
    .map(
      (line, idx) =>
        `<text x="${rightX}" y="${subStartY + idx * subLineH}" font-family="Noto Sans, Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="${subFontSize}" font-weight="700" fill="#22D3EE" letter-spacing="0.1">${escapeXml(line)}</text>`
    )
    .join('');

  const secondarySvg = secondaryText
    ? `<text x="${rightX}" y="${secondaryY}" font-family="Noto Sans, Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="400" fill="rgba(219,234,254,0.78)">${escapeXml(secondaryText)}</text>`
    : '';

  // Subtle music visualizer graphic along bottom right (below text block)
  const vizWidth = hasArtwork ? Math.min(340, rightMaxW - 160) : 420;
  const vizBarCount = hasArtwork ? 24 : 30;
  const vizBarsSvg = buildVisualizerBarsSvg(
    rightX,
    HEIGHT - 64,
    vizWidth,
    46,
    vizBarCount,
    `${params.type}:${params.title}:${params.subtitle || ''}`
  );

  // Subtle background soundwave graphic sweeping gently across far right edge for 3D depth
  const ambientBarsSvg = buildVisualizerBarsSvg(
    WIDTH - 290,
    Math.round(HEIGHT * 0.56),
    260,
    180,
    22,
    `ambient:${params.type}:${params.title}`
  );

  const logoFallbackSvg = !logoTileBuffer
    ? `<rect x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" rx="${logoRadius}" fill="url(#logoFallbackGrad)" stroke="#38BDF8" stroke-width="1.5"/>
       <text x="${logoX + logoSize / 2}" y="${logoY + logoSize * 0.72}" text-anchor="middle" font-family="Noto Sans, DejaVu Sans, Arial, sans-serif" font-size="${Math.round(logoSize * 0.58)}" font-weight="700" fill="#FFFFFF">Z</text>`
    : '';

  const artBorderSvg = hasArtwork
    ? `<rect x="${artX - 2.5}" y="${artY - 2.5}" width="${artW + 5}" height="${artH + 5}" rx="${artRadius + 2.5}" fill="none" stroke="url(#artFrameBorder)" stroke-width="3.5"/>
       <rect x="${artX - 9}" y="${artY - 9}" width="${artW + 18}" height="${artH + 18}" rx="${artRadius + 9}" fill="none" stroke="rgba(56,189,248,0.22)" stroke-width="1.5"/>`
    : '';

  // Base dark-navy & electric-blue 3D background SVG
  const backgroundSvg = Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="navyBg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#030D22"/>
          <stop offset="48%" stop-color="#061A40"/>
          <stop offset="100%" stop-color="#020B1E"/>
        </linearGradient>
        <radialGradient id="electricLeftGlow" cx="24%" cy="50%" r="44%">
          <stop offset="0%" stop-color="#1D6BFF" stop-opacity="0.52"/>
          <stop offset="48%" stop-color="#0B3B8C" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#030D22" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="cyanTopRightGlow" cx="88%" cy="14%" r="46%">
          <stop offset="0%" stop-color="#06B6D4" stop-opacity="0.30"/>
          <stop offset="55%" stop-color="#1D4ED8" stop-opacity="0.10"/>
          <stop offset="100%" stop-color="#030D22" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="royalBottomGlow" cx="76%" cy="94%" r="44%">
          <stop offset="0%" stop-color="#2563EB" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#020B1E" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="vizBarGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#67E8F9"/>
          <stop offset="45%" stop-color="#0EA5E9"/>
          <stop offset="100%" stop-color="#1D4ED8"/>
        </linearGradient>
        <linearGradient id="vizReflectGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#38BDF8"/>
          <stop offset="100%" stop-color="#030D22" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="diagBeam" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.10"/>
          <stop offset="50%" stop-color="#2563EB" stop-opacity="0.02"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="floorLine" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0"/>
          <stop offset="35%" stop-color="#38BDF8" stop-opacity="0.32"/>
          <stop offset="70%" stop-color="#2563EB" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>
        </linearGradient>
        <pattern id="techGrid" width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(56,189,248,0.045)" stroke-width="1"/>
        </pattern>
      </defs>

      <!-- Rich dark navy 3D backdrop -->
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#navyBg)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#techGrid)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#electricLeftGlow)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#cyanTopRightGlow)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#royalBottomGlow)"/>

      <!-- Subtle 3D diagonal glass light planes -->
      <polygon points="0,0 440,0 180,630 0,630" fill="url(#diagBeam)"/>
      <polygon points="880,0 1200,0 1200,320 680,630 560,630" fill="url(#diagBeam)" opacity="0.65"/>

      <!-- Subtle ambient 3D circular orbital rings -->
      <circle cx="${artX + Math.round(artW / 2)}" cy="${artY + Math.round(artH / 2)}" r="${Math.round(Math.max(artW, artH) * 0.67)}" fill="none" stroke="rgba(56,189,248,0.12)" stroke-width="1.5"/>
      <circle cx="${artX + Math.round(artW / 2)}" cy="${artY + Math.round(artH / 2)}" r="${Math.round(Math.max(artW, artH) * 0.80)}" fill="none" stroke="rgba(37,99,235,0.09)" stroke-width="1"/>

      <!-- Subtle background music visualizer watermark -->
      <g opacity="0.11">
        ${ambientBarsSvg}
      </g>

      <!-- Subtle glowing stage horizon beneath artwork -->
      <rect x="0" y="${artY + artH + 2}" width="${WIDTH}" height="1.5" fill="url(#floorLine)"/>

      <!-- Crisp outer hairline frame -->
      <rect x="14" y="14" width="${WIDTH - 28}" height="${HEIGHT - 28}" rx="20" fill="none" stroke="rgba(56,189,248,0.18)" stroke-width="1.5"/>
    </svg>
  `);

  // Foreground SVG overlay (logo wordmark, crisp white title, cyan artist/creator, accent bar, bottom visualizer, border)
  const foregroundSvg = Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="artFrameBorder" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#E0F2FE" stop-opacity="0.92"/>
          <stop offset="28%" stop-color="#38BDF8" stop-opacity="0.88"/>
          <stop offset="68%" stop-color="#2563EB" stop-opacity="0.85"/>
          <stop offset="100%" stop-color="#22D3EE" stop-opacity="0.9"/>
        </linearGradient>
        <linearGradient id="accentRule" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#22D3EE" stop-opacity="0.95"/>
          <stop offset="55%" stop-color="#2563EB" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#2563EB" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="vizBarGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#67E8F9"/>
          <stop offset="50%" stop-color="#0EA5E9"/>
          <stop offset="100%" stop-color="#1E40AF"/>
        </linearGradient>
        <linearGradient id="vizReflectGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#22D3EE"/>
          <stop offset="100%" stop-color="#030D22" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="logoFallbackGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0EA5E9"/>
          <stop offset="100%" stop-color="#1D4ED8"/>
        </linearGradient>
        <linearGradient id="topAccentBar" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#22D3EE" stop-opacity="0"/>
          <stop offset="50%" stop-color="#38BDF8" stop-opacity="0.9"/>
          <stop offset="100%" stop-color="#2563EB" stop-opacity="0"/>
        </linearGradient>
      </defs>

      <!-- Subtle top rim light -->
      <rect x="60" y="13.5" width="${WIDTH - 120}" height="2.5" rx="1.25" fill="url(#topAccentBar)"/>

      <!-- 3D glowing rounded rectangular frame around actual artwork -->
      ${artBorderSvg}

      <!-- RIGHT TOP: Small crisp Zedvevo logo (never overpowering title) -->
      ${logoFallbackSvg}
      <text x="${wordmarkX}" y="${wordmarkY}" font-family="Noto Sans, Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="${hasArtwork ? 26 : 32}" font-weight="700" fill="#FFFFFF" letter-spacing="2.4">${brandSvgMarkup}</text>

      <!-- Quiet eyebrow content type indicator -->
      <rect x="${rightX}" y="${eyebrowY - 12}" width="26" height="3.5" rx="1.75" fill="#22D3EE"/>
      <text x="${rightX + 36}" y="${eyebrowY - 5}" font-family="Noto Sans, Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="15" font-weight="700" fill="#67E8F9" letter-spacing="2.2">${escapeXml(typeLabel)}</text>

      <!-- RIGHT MIDDLE: White content title + Cyan artist/creator/category/host/author/role -->
      ${titleSvg}
      ${subSvg}

      <!-- Subtle accent divider rule -->
      <rect x="${rightX}" y="${dividerY}" width="${Math.min(240, rightMaxW)}" height="3" rx="1.5" fill="url(#accentRule)"/>
      ${secondarySvg}

      <!-- RIGHT BOTTOM: Music visualizer bars + subtle domain label -->
      <line x1="${rightX}" y1="${HEIGHT - 64}" x2="${WIDTH - 62}" y2="${HEIGHT - 64}" stroke="rgba(56,189,248,0.18)" stroke-width="1"/>
      ${vizBarsSvg}
      <text x="${WIDTH - 62}" y="${HEIGHT - 58}" text-anchor="end" font-family="Noto Sans, Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="19" font-weight="700" fill="#7DD3FC" letter-spacing="0.4">${escapeXml(domainLabel)}</text>
    </svg>
  `);

  const layers: OverlayOptions[] = [];

  if (hasArtwork && artGlowBuffer) {
    layers.push({ input: artGlowBuffer, top: artY - 56, left: artX - 56 });
  }
  if (hasArtwork && artShadowBuffer) {
    layers.push({ input: artShadowBuffer, top: artY - 56, left: artX - 56 });
  }
  if (hasArtwork && cardReflectionBuffer) {
    layers.push({ input: cardReflectionBuffer, top: artY + artH + 8, left: artX });
  }
  if (hasArtwork && cardArtBuffer) {
    layers.push({ input: cardArtBuffer, top: artY, left: artX });
  }

  layers.push({ input: foregroundSvg, top: 0, left: 0 });

  if (logoTileBuffer) {
    layers.push({ input: logoTileBuffer, top: logoY, left: logoX });
  }

  const pipeline = sharp(backgroundSvg)
    .resize(WIDTH, HEIGHT, { fit: 'cover' })
    .composite(layers);

  const outputBuffer =
    format === 'webp'
      ? await pipeline.webp({ quality: 86 }).toBuffer()
      : await pipeline.jpeg({ quality: 90, progressive: true, chromaSubsampling: '4:4:4' }).toBuffer();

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
