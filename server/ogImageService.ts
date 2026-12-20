import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import opentype, { type Font } from 'opentype.js';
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
  featuring?: string;
  producer?: string;
  secondary?: string;
  description?: string;
  badge?: string;
  brandName?: string;
  domainLabel?: string;
  artworkBuffer?: Buffer | null;
  logoBuffer?: Buffer | null;
  accentColor?: string;
  primaryColor?: string;
  format?: 'jpeg' | 'png' | 'webp';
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

interface LoadedOgFonts {
  bold: Font | null;
  regular: Font | null;
  fallbackBold: Font | null;
  fallbackRegular: Font | null;
}

const OG_DESIGN_VERSION = 'v5-vector-fonts';
const OG_CACHE = new Map<string, CacheEntry>();
const OG_CACHE_MAX_BYTES = 40 * 1024 * 1024;
const OG_CACHE_MAX_ENTRIES = 160;
const OG_CACHE_TTL_MS = 15 * 60_000;
let ogCacheBytes = 0;

let fontsPromise: Promise<LoadedOgFonts> | null = null;

function resolveModuleDir(): string {
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
}

function findAssetPath(relativeCandidates: string[]): string | null {
  const cwd = process.cwd();
  const moduleDir = resolveModuleDir();
  const roots = Array.from(
    new Set([
      cwd,
      moduleDir,
      path.resolve(moduleDir, '..'),
      path.resolve(moduleDir, '../..'),
    ])
  );
  for (const rel of relativeCandidates) {
    if (path.isAbsolute(rel)) {
      if (fs.existsSync(rel)) return rel;
      continue;
    }
    for (const root of roots) {
      const candidate = path.resolve(root, rel);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

async function loadOpentypeFont(candidates: string[]): Promise<Font | null> {
  const fontPath = findAssetPath(candidates);
  if (!fontPath) return null;
  try {
    const buf = await fs.promises.readFile(fontPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return opentype.parse(ab);
  } catch {
    return null;
  }
}

async function ensureOgFontsLoaded(): Promise<LoadedOgFonts> {
  if (!fontsPromise) {
    fontsPromise = (async () => {
      const [bold, regular, fallbackBold, fallbackRegular] = await Promise.all([
        loadOpentypeFont([
          'server/fonts/NotoSans-Bold.ttf',
          'fonts/NotoSans-Bold.ttf',
          '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
          'server/fonts/DejaVuSans-Bold.ttf',
        ]),
        loadOpentypeFont([
          'server/fonts/NotoSans-Regular.ttf',
          'fonts/NotoSans-Regular.ttf',
          '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
          'server/fonts/DejaVuSans.ttf',
        ]),
        loadOpentypeFont([
          'server/fonts/DejaVuSans-Bold.ttf',
          'fonts/DejaVuSans-Bold.ttf',
          '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        ]),
        loadOpentypeFont([
          'server/fonts/DejaVuSans.ttf',
          'fonts/DejaVuSans.ttf',
          '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        ]),
      ]);
      if (!bold && !regular && !fallbackBold && !fallbackRegular) {
        // Reset promise so a future call can retry if filesystem was transiently unavailable
        fontsPromise = null;
      }
      return {
        bold: bold || fallbackBold,
        regular: regular || fallbackRegular,
        fallbackBold: fallbackBold || bold,
        fallbackRegular: fallbackRegular || regular,
      };
    })();
  }
  return fontsPromise;
}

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

function sanitizeUtf8DisplayText(raw: string): string {
  const cleaned = (raw || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F\uFFFD\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(undefined|null|n\/a)$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function resolveGlyphRun(
  ch: string,
  weight: 'bold' | 'regular',
  fonts: LoadedOgFonts
): { font: Font; char: string } | null {
  const primary = weight === 'bold' ? fonts.bold : fonts.regular;
  const secondary = weight === 'bold' ? fonts.fallbackBold : fonts.fallbackRegular;

  if (primary && primary.charToGlyphIndex(ch) > 0) {
    return { font: primary, char: ch };
  }
  if (secondary && secondary.charToGlyphIndex(ch) > 0) {
    return { font: secondary, char: ch };
  }

  // Try decomposing accented/compatibility characters cleanly before dropping unsupported symbols (e.g. emojis)
  const simplified = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (simplified && simplified !== ch) {
    const baseChar = Array.from(simplified)[0];
    if (baseChar) {
      if (primary && primary.charToGlyphIndex(baseChar) > 0) {
        return { font: primary, char: baseChar };
      }
      if (secondary && secondary.charToGlyphIndex(baseChar) > 0) {
        return { font: secondary, char: baseChar };
      }
    }
  }

  return null;
}

function measureVectorTextWidth(
  text: string,
  fontSize: number,
  weight: 'bold' | 'regular',
  letterSpacing: number,
  fonts: LoadedOgFonts
): number {
  const cleaned = sanitizeUtf8DisplayText(text);
  if (!cleaned) return 0;

  const chars = Array.from(cleaned);
  let totalWidth = 0;
  let prevFont: Font | null = null;
  let prevGlyph: opentype.Glyph | null = null;

  for (let i = 0; i < chars.length; i++) {
    const resolved = resolveGlyphRun(chars[i], weight, fonts);
    if (!resolved) continue;

    const { font, char } = resolved;
    const glyph = font.charToGlyph(char);
    const scale = fontSize / (font.unitsPerEm || 1000);

    if (prevFont === font && prevGlyph) {
      totalWidth += font.getKerningValue(prevGlyph, glyph) * scale;
    }

    const advance = (glyph.advanceWidth ?? font.unitsPerEm * 0.5) * scale;
    totalWidth += advance + (i < chars.length - 1 ? letterSpacing : 0);
    prevFont = font;
    prevGlyph = glyph;
  }

  return totalWidth;
}

/**
 * Converts text into pure SVG `<path>` vector outlines using bundled TrueType fonts.
 * Never depends on OS `fontconfig` or system fonts, eliminating tofu/square boxes on Vercel.
 */
function renderVectorTextPath(options: {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  weight?: 'bold' | 'regular';
  fill: string;
  fillOpacity?: number;
  letterSpacing?: number;
  align?: 'left' | 'center' | 'right';
  fonts: LoadedOgFonts;
}): string {
  const {
    text,
    x,
    y,
    fontSize,
    weight = 'bold',
    fill,
    fillOpacity,
    letterSpacing = 0,
    align = 'left',
    fonts,
  } = options;

  const cleaned = sanitizeUtf8DisplayText(text);
  if (!cleaned) return '';

  const totalWidth = measureVectorTextWidth(cleaned, fontSize, weight, letterSpacing, fonts);
  let cursorX = x;
  if (align === 'right') cursorX = x - totalWidth;
  else if (align === 'center') cursorX = x - totalWidth / 2;

  const chars = Array.from(cleaned);
  const pathChunks: string[] = [];
  let prevFont: Font | null = null;
  let prevGlyph: opentype.Glyph | null = null;

  for (let i = 0; i < chars.length; i++) {
    const resolved = resolveGlyphRun(chars[i], weight, fonts);
    if (!resolved) continue;

    const { font, char } = resolved;
    const glyph = font.charToGlyph(char);
    const scale = fontSize / (font.unitsPerEm || 1000);

    if (prevFont === font && prevGlyph) {
      cursorX += font.getKerningValue(prevGlyph, glyph) * scale;
    }

    const d = glyph.getPath(cursorX, y, fontSize).toPathData(2);
    if (d) {
      pathChunks.push(d);
    }

    const advance = (glyph.advanceWidth ?? font.unitsPerEm * 0.5) * scale;
    cursorX += advance + letterSpacing;
    prevFont = font;
    prevGlyph = glyph;
  }

  if (pathChunks.length === 0) return '';
  const opacityAttr = fillOpacity !== undefined && fillOpacity < 1 ? ` fill-opacity="${fillOpacity.toFixed(2)}"` : '';
  return `<path d="${pathChunks.join('')}" fill="${fill}"${opacityAttr}/>`;
}

/**
 * Tokenize string so long hyphenated/slashed titles (e.g. "Chamzy Kay-Champagne") break gracefully.
 */
function tokenizeForWrap(raw: string): string[] {
  const cleaned = sanitizeUtf8DisplayText(raw);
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

function truncateToWidthPx(
  text: string,
  maxWidthPx: number,
  fontSize: number,
  weight: 'bold' | 'regular',
  letterSpacing: number,
  fonts: LoadedOgFonts
): string {
  const clean = sanitizeUtf8DisplayText(text);
  if (!clean) return '';
  if (measureVectorTextWidth(clean, fontSize, weight, letterSpacing, fonts) <= maxWidthPx) {
    return clean;
  }
  const chars = Array.from(clean);
  while (chars.length > 1) {
    chars.pop();
    const candidate = `${chars.join('').trimEnd()}…`;
    if (measureVectorTextWidth(candidate, fontSize, weight, letterSpacing, fonts) <= maxWidthPx) {
      return candidate;
    }
  }
  return clean.slice(0, 1);
}

function wrapTextByWidthPx(
  text: string,
  maxWidthPx: number,
  fontSize: number,
  maxLines: number,
  weight: 'bold' | 'regular',
  letterSpacing: number,
  fonts: LoadedOgFonts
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
      if (measureVectorTextWidth(tok, fontSize, weight, letterSpacing, fonts) > maxWidthPx) {
        lines.push(truncateToWidthPx(tok, maxWidthPx, fontSize, weight, letterSpacing, fonts));
        overflowed = true;
        if (lines.length >= maxLines) {
          return { lines: lines.slice(0, maxLines), overflowed: true };
        }
      } else {
        current = tok;
      }
    } else if (measureVectorTextWidth(candidate, fontSize, weight, letterSpacing, fonts) <= maxWidthPx) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        lines[maxLines - 1] = truncateToWidthPx(
          `${lines[maxLines - 1]}…`,
          maxWidthPx,
          fontSize,
          weight,
          letterSpacing,
          fonts
        );
        return { lines, overflowed: true };
      }
      if (measureVectorTextWidth(tok, fontSize, weight, letterSpacing, fonts) > maxWidthPx) {
        lines.push(truncateToWidthPx(tok, maxWidthPx, fontSize, weight, letterSpacing, fonts));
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
      lines[maxLines - 1] = truncateToWidthPx(
        `${lines[maxLines - 1]}…`,
        maxWidthPx,
        fontSize,
        weight,
        letterSpacing,
        fonts
      );
      overflowed = true;
    }
  }

  return { lines, overflowed };
}

function pickOptimalTitleLayout(
  title: string,
  maxWidthPx: number,
  sizes: number[],
  maxLines: number,
  fonts: LoadedOgFonts
): { fontSize: number; lines: string[] } {
  const clean = sanitizeUtf8DisplayText(title) || 'Zedvevo';
  for (const size of sizes) {
    const wrapped = wrapTextByWidthPx(clean, maxWidthPx, size, maxLines, 'bold', -0.4, fonts);
    if (!wrapped.overflowed && wrapped.lines.length <= maxLines) {
      return { fontSize: size, lines: wrapped.lines };
    }
  }
  const smallest = sizes[sizes.length - 1];
  return {
    fontSize: smallest,
    lines: wrapTextByWidthPx(clean, maxWidthPx, smallest, maxLines, 'bold', -0.4, fonts).lines,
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
  const hash = crypto.createHash('sha1').update(seedKey || 'zedvevo').digest();
  const gap = 5;
  const barW = Math.max(4, Math.floor((width - gap * (barCount - 1)) / barCount));
  const bars: string[] = [];

  for (let i = 0; i < barCount; i++) {
    const progress = i / Math.max(1, barCount - 1);
    const envelope = Math.sin(progress * Math.PI);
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
  // Always ensure bundled TTF fonts are parsed and ready before rendering SVG paths
  const fonts = await ensureOgFontsLoaded();

  const format = params.format === 'webp' ? 'webp' : params.format === 'png' ? 'png' : 'jpeg';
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
        feat: params.featuring || '',
        prod: params.producer || '',
        sec: params.secondary || '',
        brand: params.brandName || '',
        domain: params.domainLabel || '',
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
  const brandName = (sanitizeUtf8DisplayText(params.brandName || 'ZEDVEVO') || 'ZEDVEVO').slice(0, 24).toUpperCase();
  const domainLabel = sanitizeUtf8DisplayText(params.domainLabel || 'zedvevo.xyz').slice(0, 48) || 'zedvevo.xyz';
  const typeLabel = getTypeLabel(params.type);
  const isHomeType = params.type === 'home';

  const primaryVisualBuffer = isHomeType
    ? (params.logoBuffer && params.logoBuffer.length >= 64 ? params.logoBuffer : params.artworkBuffer)
    : (params.artworkBuffer && params.artworkBuffer.length >= 64 ? params.artworkBuffer : null);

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

  const logoSize = hasArtwork ? 46 : 54;
  const logoRadius = hasArtwork ? 13 : 15;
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

  // Right-side layout coordinates
  const rightX = hasArtwork ? artX + artW + 56 : 88;
  const rightMaxW = hasArtwork ? WIDTH - rightX - 60 : WIDTH - 176;

  // TOP RIGHT: Small Zedvevo logo tile + ZEDVEVO wordmark + subtle Music • Videos • Podcasts branding
  const logoX = rightX;
  const logoY = hasArtwork ? 68 : 96;
  const wordmarkX = logoX + logoSize + 14;
  const wordmarkFontSize = hasArtwork ? 25 : 30;
  const wordmarkY = logoY + (hasArtwork ? 24 : 29);

  let brandWordmarkPaths = '';
  if (brandName === 'ZEDVEVO') {
    const zedWidth = measureVectorTextWidth('ZED', wordmarkFontSize, 'bold', 2.2, fonts);
    brandWordmarkPaths =
      renderVectorTextPath({
        text: 'ZED',
        x: wordmarkX,
        y: wordmarkY,
        fontSize: wordmarkFontSize,
        weight: 'bold',
        fill: '#FFFFFF',
        letterSpacing: 2.2,
        fonts,
      }) +
      renderVectorTextPath({
        text: 'VEVO',
        x: wordmarkX + zedWidth + 2.2,
        y: wordmarkY,
        fontSize: wordmarkFontSize,
        weight: 'bold',
        fill: '#22D3EE',
        letterSpacing: 2.2,
        fonts,
      });
  } else {
    brandWordmarkPaths = renderVectorTextPath({
      text: brandName,
      x: wordmarkX,
      y: wordmarkY,
      fontSize: wordmarkFontSize,
      weight: 'bold',
      fill: '#FFFFFF',
      letterSpacing: 2.2,
      fonts,
    });
  }

  const brandSublinePath = renderVectorTextPath({
    text: 'MUSIC • VIDEOS • PODCASTS',
    x: wordmarkX,
    y: logoY + (hasArtwork ? 43 : 49),
    fontSize: 12,
    weight: 'bold',
    fill: '#7DD3FC',
    fillOpacity: 0.78,
    letterSpacing: 1.8,
    fonts,
  });

  // Eyebrow content-type tag cleanly under the logo row
  const eyebrowY = logoY + logoSize + 36;
  const typeLabelPath = renderVectorTextPath({
    text: typeLabel,
    x: rightX + 34,
    y: eyebrowY,
    fontSize: 14,
    weight: 'bold',
    fill: '#67E8F9',
    letterSpacing: 2.0,
    fonts,
  });

  // Prepare clean UTF-8 content fields (omit empty fields automatically)
  const cleanTitle = sanitizeUtf8DisplayText(params.title || 'Zedvevo') || 'Zedvevo';
  const cleanSubtitle = sanitizeUtf8DisplayText(params.subtitle || '');
  const cleanFeat = sanitizeUtf8DisplayText(params.featuring || '').replace(/^(?:ft\.?|feat\.?)\s+/i, '').trim();
  const cleanProducer = sanitizeUtf8DisplayText(params.producer || '').replace(/^(?:prod\.?\s*by|produced\s*by)\s+/i, '').trim();
  const cleanSecondary = sanitizeUtf8DisplayText(params.secondary || '');

  const featDisplay = cleanFeat ? `ft. ${cleanFeat}` : '';
  const metaParts: string[] = [];
  if (cleanProducer) metaParts.push(`Prod. by ${cleanProducer}`);
  if (cleanSecondary) metaParts.push(cleanSecondary);
  const combinedMetaLine = metaParts.join(' • ');

  // MIDDLE CONTENT: Title (bold WHITE) -> Artist/Creator/Category/Host/Author/Role (bright CYAN) -> Featuring -> Producer/Meta
  const titleFontChoices = hasArtwork
    ? isLandscapeVisual
      ? [46, 40, 35, 31, 27]
      : [54, 47, 41, 36, 31]
    : [60, 52, 46, 40];
  const { fontSize: titleFontSize, lines: titleLines } = pickOptimalTitleLayout(
    cleanTitle,
    rightMaxW,
    titleFontChoices,
    3,
    fonts
  );
  const titleLineH = Math.round(titleFontSize * 1.15);

  const subFontSize = hasArtwork ? 28 : 30;
  const subLineH = Math.round(subFontSize * 1.22);
  const subWrapped = cleanSubtitle
    ? wrapTextByWidthPx(cleanSubtitle, rightMaxW, subFontSize, 2, 'bold', 0, fonts)
    : { lines: [], overflowed: false };

  const featFontSize = 21;
  const featLineH = 26;
  const featWrapped = featDisplay
    ? wrapTextByWidthPx(featDisplay, rightMaxW, featFontSize, 2, 'bold', 0, fonts)
    : { lines: [], overflowed: false };

  const metaFontSize = 19;
  const metaText = combinedMetaLine
    ? truncateToWidthPx(combinedMetaLine, rightMaxW, metaFontSize, 'regular', 0, fonts)
    : '';

  const middleTop = eyebrowY + 22;
  const middleBottom = HEIGHT - 122;
  const blockH =
    titleLines.length * titleLineH +
    (subWrapped.lines.length > 0 ? 14 + subWrapped.lines.length * subLineH : 0) +
    (featWrapped.lines.length > 0 ? 8 + featWrapped.lines.length * featLineH : 0) +
    (metaText ? 26 + 22 : 16);

  const titleStartY = Math.max(
    middleTop + Math.round(titleFontSize * 0.85),
    Math.round(middleTop + Math.max(0, middleBottom - middleTop - blockH) / 2 + titleFontSize * 0.82)
  );
  const lastTitleBaselineY = titleStartY + (titleLines.length - 1) * titleLineH;

  const subStartY = lastTitleBaselineY + Math.round(titleLineH * 0.36) + subFontSize;
  const lastSubBaselineY =
    subWrapped.lines.length > 0
      ? subStartY + (subWrapped.lines.length - 1) * subLineH
      : lastTitleBaselineY;

  const featStartY = lastSubBaselineY + Math.round(subLineH * 0.22) + featFontSize;
  const lastContentBaselineY =
    featWrapped.lines.length > 0
      ? featStartY + (featWrapped.lines.length - 1) * featLineH
      : lastSubBaselineY;

  const dividerY = lastContentBaselineY + 20;
  const metaY = dividerY + 28;

  const titlePaths = titleLines
    .map((line, idx) =>
      renderVectorTextPath({
        text: line,
        x: rightX,
        y: titleStartY + idx * titleLineH,
        fontSize: titleFontSize,
        weight: 'bold',
        fill: '#FFFFFF',
        letterSpacing: -0.4,
        fonts,
      })
    )
    .join('');

  const subPaths = subWrapped.lines
    .map((line, idx) =>
      renderVectorTextPath({
        text: line,
        x: rightX,
        y: subStartY + idx * subLineH,
        fontSize: subFontSize,
        weight: 'bold',
        fill: '#22D3EE',
        fonts,
      })
    )
    .join('');

  const featPaths = featWrapped.lines
    .map((line, idx) =>
      renderVectorTextPath({
        text: line,
        x: rightX,
        y: featStartY + idx * featLineH,
        fontSize: featFontSize,
        weight: 'bold',
        fill: '#BAE6FD',
        fonts,
      })
    )
    .join('');

  const metaPath = metaText
    ? renderVectorTextPath({
        text: metaText,
        x: rightX,
        y: metaY,
        fontSize: metaFontSize,
        weight: 'regular',
        fill: '#E2E8F0',
        fillOpacity: 0.84,
        fonts,
      })
    : '';

  const domainPath = renderVectorTextPath({
    text: domainLabel,
    x: WIDTH - 60,
    y: HEIGHT - 56,
    fontSize: 19,
    weight: 'bold',
    fill: '#7DD3FC',
    align: 'right',
    letterSpacing: 0.4,
    fonts,
  });

  const logoFallbackPaths = !logoTileBuffer
    ? `<rect x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" rx="${logoRadius}" fill="url(#logoFallbackGrad)" stroke="#38BDF8" stroke-width="1.5"/>` +
      renderVectorTextPath({
        text: brandName.slice(0, 1) || 'Z',
        x: logoX + logoSize / 2,
        y: logoY + Math.round(logoSize * 0.72),
        fontSize: Math.round(logoSize * 0.58),
        weight: 'bold',
        fill: '#FFFFFF',
        align: 'center',
        fonts,
      })
    : '';

  const vizWidth = hasArtwork ? Math.min(340, rightMaxW - 155) : 420;
  const vizBarCount = hasArtwork ? 24 : 30;
  const vizBarsSvg = buildVisualizerBarsSvg(
    rightX,
    HEIGHT - 62,
    vizWidth,
    44,
    vizBarCount,
    `${params.type}:${cleanTitle}:${cleanSubtitle}`
  );

  const ambientBarsSvg = buildVisualizerBarsSvg(
    WIDTH - 290,
    Math.round(HEIGHT * 0.56),
    260,
    180,
    22,
    `ambient:${params.type}:${cleanTitle}`
  );

  const artBorderSvg = hasArtwork
    ? `<rect x="${artX - 2.5}" y="${artY - 2.5}" width="${artW + 5}" height="${artH + 5}" rx="${artRadius + 2.5}" fill="none" stroke="url(#artFrameBorder)" stroke-width="3.5"/>
       <rect x="${artX - 9}" y="${artY - 9}" width="${artW + 18}" height="${artH + 18}" rx="${artRadius + 9}" fill="none" stroke="rgba(56,189,248,0.22)" stroke-width="1.5"/>`
    : '';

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

      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#navyBg)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#techGrid)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#electricLeftGlow)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#cyanTopRightGlow)"/>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#royalBottomGlow)"/>

      <polygon points="0,0 440,0 180,630 0,630" fill="url(#diagBeam)"/>
      <polygon points="880,0 1200,0 1200,320 680,630 560,630" fill="url(#diagBeam)" opacity="0.65"/>

      <circle cx="${artX + Math.round(artW / 2)}" cy="${artY + Math.round(artH / 2)}" r="${Math.round(Math.max(artW, artH) * 0.67)}" fill="none" stroke="rgba(56,189,248,0.12)" stroke-width="1.5"/>
      <circle cx="${artX + Math.round(artW / 2)}" cy="${artY + Math.round(artH / 2)}" r="${Math.round(Math.max(artW, artH) * 0.80)}" fill="none" stroke="rgba(37,99,235,0.09)" stroke-width="1"/>

      <g opacity="0.11">
        ${ambientBarsSvg}
      </g>

      <rect x="0" y="${artY + artH + 2}" width="${WIDTH}" height="1.5" fill="url(#floorLine)"/>
      <rect x="14" y="14" width="${WIDTH - 28}" height="${HEIGHT - 28}" rx="20" fill="none" stroke="rgba(56,189,248,0.18)" stroke-width="1.5"/>
    </svg>
  `);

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

      <rect x="60" y="13.5" width="${WIDTH - 120}" height="2.5" rx="1.25" fill="url(#topAccentBar)"/>

      ${artBorderSvg}

      ${logoFallbackPaths}
      ${brandWordmarkPaths}
      ${brandSublinePath}

      <rect x="${rightX}" y="${eyebrowY - 7}" width="24" height="3.5" rx="1.75" fill="#22D3EE"/>
      ${typeLabelPath}

      ${titlePaths}
      ${subPaths}
      ${featPaths}

      <rect x="${rightX}" y="${dividerY}" width="${Math.min(240, rightMaxW)}" height="3" rx="1.5" fill="url(#accentRule)"/>
      ${metaPath}

      <line x1="${rightX}" y1="${HEIGHT - 62}" x2="${WIDTH - 60}" y2="${HEIGHT - 62}" stroke="rgba(56,189,248,0.18)" stroke-width="1"/>
      ${vizBarsSvg}
      ${domainPath}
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
      : format === 'png'
      ? await pipeline.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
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
    'public/assets/zedvevo-icon-512.png',
    'public/assets/zedvevo-icon-192.png',
    'assets/zedvevo-icon-512.png',
  ];
  const resolved = findAssetPath(candidates);
  if (resolved) {
    try {
      const buf = fs.readFileSync(resolved);
      if (buf.length > 64) return buf;
    } catch {
      // fall through
    }
  }
  return null;
}
