/**
 * Pure-Node.js serverless MP3 analyzer, concatenator, and ID3v2.3 muxer.
 * Zero binary dependencies (works on Vercel, AWS Lambda, Cloud Run, and local Node).
 */

export interface Mp3ExtractResult {
  framesBuffer: Buffer;
  durationSec: number;
  sampleRate: number;
  bitrateKbps: number;
  frameCount: number;
  isValidMp3: boolean;
}

export interface Mp3ConcatParams {
  jingleBuffer?: Buffer | null;
  songBuffer: Buffer;
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  genre?: string;
  year?: string;
  copyright?: string;
  comment?: string;
  coverBuffer?: Buffer | null;
  coverMime?: string;
}

const BITRATES_MPEG1_L3 = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const BITRATES_MPEG2_L3 = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

const SAMPLE_RATES_MPEG1 = [44100, 48000, 32000, 0];
const SAMPLE_RATES_MPEG2 = [22050, 24000, 16000, 0];
const SAMPLE_RATES_MPEG25 = [11025, 12000, 8000, 0];

interface ParsedFrameHeader {
  version: '1' | '2' | '2.5';
  layer: number;
  bitrateKbps: number;
  sampleRate: number;
  samplesPerFrame: number;
  frameSize: number;
  channelMode: number;
}

function parseMp3FrameHeader(buf: Buffer, offset: number): ParsedFrameHeader | null {
  if (offset + 4 > buf.length) return null;
  const b0 = buf[offset];
  const b1 = buf[offset + 1];
  const b2 = buf[offset + 2];
  const b3 = buf[offset + 3];

  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;

  const versionBits = (b1 >> 3) & 0x03;
  if (versionBits === 1) return null; // reserved

  const layerBits = (b1 >> 1) & 0x03;
  if (layerBits !== 1) return null; // Layer III only

  const bitrateIdx = (b2 >> 4) & 0x0f;
  if (bitrateIdx === 0 || bitrateIdx === 15) return null;

  const sampleRateIdx = (b2 >> 2) & 0x03;
  if (sampleRateIdx === 3) return null;

  const padding = (b2 >> 1) & 0x01;
  const channelMode = (b3 >> 6) & 0x03;

  const version: '1' | '2' | '2.5' =
    versionBits === 3 ? '1' : versionBits === 2 ? '2' : '2.5';
  const bitrateKbps =
    version === '1' ? BITRATES_MPEG1_L3[bitrateIdx] : BITRATES_MPEG2_L3[bitrateIdx];
  const sampleRate =
    version === '1'
      ? SAMPLE_RATES_MPEG1[sampleRateIdx]
      : version === '2'
        ? SAMPLE_RATES_MPEG2[sampleRateIdx]
        : SAMPLE_RATES_MPEG25[sampleRateIdx];

  if (!bitrateKbps || !sampleRate) return null;

  const samplesPerFrame = version === '1' ? 1152 : 576;
  const coeff = version === '1' ? 144 : 72;
  const frameSize = Math.floor((coeff * bitrateKbps * 1000) / sampleRate) + padding;

  if (frameSize < 24 || offset + frameSize > buf.length) return null;

  return {
    version,
    layer: 3,
    bitrateKbps,
    sampleRate,
    samplesPerFrame,
    frameSize,
    channelMode,
  };
}

function getLeadingId3v2End(buf: Buffer): number {
  let offset = 0;
  while (
    offset + 10 <= buf.length &&
    buf[offset] === 0x49 &&
    buf[offset + 1] === 0x44 &&
    buf[offset + 2] === 0x33
  ) {
    const flags = buf[offset + 5];
    const size =
      ((buf[offset + 6] & 0x7f) << 21) |
      ((buf[offset + 7] & 0x7f) << 14) |
      ((buf[offset + 8] & 0x7f) << 7) |
      (buf[offset + 9] & 0x7f);
    const footerSize = (flags & 0x10) !== 0 ? 10 : 0;
    const nextOffset = offset + 10 + size + footerSize;
    if (nextOffset <= offset || nextOffset > buf.length) break;
    offset = nextOffset;
  }
  return offset;
}

function getTrailingAudioEnd(buf: Buffer, minOffset: number): number {
  let end = buf.length;
  // Strip ID3v1 / ID3v1.1 (last 128 bytes starting with "TAG")
  if (
    end - 128 >= minOffset &&
    buf[end - 128] === 0x54 &&
    buf[end - 127] === 0x41 &&
    buf[end - 126] === 0x47
  ) {
    end -= 128;
  }
  // Strip APEv2 footer ("APETAGEX" 32 bytes before end)
  if (end - 32 >= minOffset && buf.subarray(end - 32, end - 24).toString('ascii') === 'APETAGEX') {
    const tagSize = buf.readUInt32LE(end - 20);
    const flags = buf.readUInt32LE(end - 12);
    const hasHeader = (flags & 0x80000000) !== 0 ? 32 : 0;
    const candidateEnd = end - tagSize - hasHeader;
    if (candidateEnd >= minOffset) {
      end = candidateEnd;
    }
  }
  return end;
}

function isXingOrVbriMetadataFrame(buf: Buffer, frameOffset: number, header: ParsedFrameHeader): boolean {
  const isMono = header.channelMode === 3;
  const sideInfoSize = header.version === '1' ? (isMono ? 17 : 32) : isMono ? 9 : 17;
  const xingPos = frameOffset + 4 + sideInfoSize;
  if (xingPos + 4 <= frameOffset + header.frameSize) {
    const marker = buf.subarray(xingPos, xingPos + 4).toString('ascii');
    if (marker === 'Xing' || marker === 'Info') return true;
  }
  const vbriPos = frameOffset + 4 + 32;
  if (vbriPos + 4 <= frameOffset + header.frameSize) {
    const marker = buf.subarray(vbriPos, vbriPos + 4).toString('ascii');
    if (marker === 'VBRI') return true;
  }
  return false;
}

export function extractCleanMp3Frames(rawBuffer: Buffer): Mp3ExtractResult {
  if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length < 128) {
    return {
      framesBuffer: Buffer.alloc(0),
      durationSec: 0,
      sampleRate: 44100,
      bitrateKbps: 128,
      frameCount: 0,
      isValidMp3: false,
    };
  }

  const startOffset = getLeadingId3v2End(rawBuffer);
  const endOffset = getTrailingAudioEnd(rawBuffer, startOffset);

  // Locate first valid synchronized sequence of >= 2 consecutive MPEG Layer III frames
  let cursor = startOffset;
  let firstFrameOffset = -1;
  while (cursor + 4 < endOffset) {
    const hdr = parseMp3FrameHeader(rawBuffer, cursor);
    if (hdr && cursor + hdr.frameSize + 4 <= endOffset) {
      const nextHdr = parseMp3FrameHeader(rawBuffer, cursor + hdr.frameSize);
      if (nextHdr) {
        firstFrameOffset = cursor;
        break;
      }
    }
    cursor += 1;
  }

  if (firstFrameOffset === -1) {
    return {
      framesBuffer: Buffer.alloc(0),
      durationSec: 0,
      sampleRate: 44100,
      bitrateKbps: 128,
      frameCount: 0,
      isValidMp3: false,
    };
  }

  const chunks: Buffer[] = [];
  let totalFrames = 0;
  let totalSamples = 0;
  let sampleRate = 44100;
  let bitrateSum = 0;

  let pos = firstFrameOffset;
  let isVeryFirst = true;

  while (pos + 4 <= endOffset) {
    const hdr = parseMp3FrameHeader(rawBuffer, pos);
    if (!hdr) {
      // Attempt minor resync up to 4KB ahead if there is padding/garbage between frames
      let resyncPos = -1;
      const maxScan = Math.min(endOffset - 4, pos + 4096);
      for (let scan = pos + 1; scan < maxScan; scan++) {
        const testHdr = parseMp3FrameHeader(rawBuffer, scan);
        if (testHdr && scan + testHdr.frameSize + 4 <= endOffset && parseMp3FrameHeader(rawBuffer, scan + testHdr.frameSize)) {
          resyncPos = scan;
          break;
        }
      }
      if (resyncPos === -1) break;
      pos = resyncPos;
      continue;
    }

    if (pos + hdr.frameSize > endOffset) break;

    if (isVeryFirst && isXingOrVbriMetadataFrame(rawBuffer, pos, hdr)) {
      isVeryFirst = false;
      pos += hdr.frameSize;
      continue;
    }
    isVeryFirst = false;

    chunks.push(rawBuffer.subarray(pos, pos + hdr.frameSize));
    totalFrames += 1;
    totalSamples += hdr.samplesPerFrame;
    sampleRate = hdr.sampleRate;
    bitrateSum += hdr.bitrateKbps;
    pos += hdr.frameSize;
  }

  if (totalFrames === 0) {
    return {
      framesBuffer: Buffer.alloc(0),
      durationSec: 0,
      sampleRate: 44100,
      bitrateKbps: 128,
      frameCount: 0,
      isValidMp3: false,
    };
  }

  return {
    framesBuffer: Buffer.concat(chunks),
    durationSec: totalSamples / sampleRate,
    sampleRate,
    bitrateKbps: Math.round(bitrateSum / totalFrames),
    frameCount: totalFrames,
    isValidMp3: true,
  };
}

export function probeMp3DurationSync(rawBuffer: Buffer): number {
  const extracted = extractCleanMp3Frames(rawBuffer);
  return extracted.isValidMp3 ? extracted.durationSec : 0;
}

function encodeSynchsafe32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out[0] = (value >> 21) & 0x7f;
  out[1] = (value >> 14) & 0x7f;
  out[2] = (value >> 7) & 0x7f;
  out[3] = value & 0x7f;
  return out;
}

function createId3v23TextFrame(frameId: string, text: string): Buffer {
  const clean = (text || '').trim();
  if (!clean) return Buffer.alloc(0);
  // UTF-16LE with BOM encoding (encoding byte 0x01) preserves all international/Bemba/Nyanja characters cleanly
  const utf16 = Buffer.from(clean, 'utf16le');
  const payload = Buffer.concat([Buffer.from([0x01, 0xff, 0xfe]), utf16]);
  const header = Buffer.alloc(10);
  header.write(frameId.slice(0, 4), 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  header.writeUInt16BE(0, 8);
  return Buffer.concat([header, payload]);
}

function createId3v23CommentFrame(commentText: string): Buffer {
  const clean = (commentText || '').trim();
  if (!clean) return Buffer.alloc(0);
  const utf16 = Buffer.from(clean, 'utf16le');
  // Encoding (1 byte 0x01) + Language ("eng" 3 bytes) + Short description BOM+null (0xFF 0xFE 0x00 0x00) + Text BOM+UTF16LE
  const payload = Buffer.concat([
    Buffer.from([0x01, 0x65, 0x6e, 0x67, 0xff, 0xfe, 0x00, 0x00, 0xff, 0xfe]),
    utf16,
  ]);
  const header = Buffer.alloc(10);
  header.write('COMM', 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  header.writeUInt16BE(0, 8);
  return Buffer.concat([header, payload]);
}

function detectImageMime(buffer: Buffer, fallback = 'image/jpeg'): string | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;
  // JPEG magic: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  // PNG magic: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  // WebP magic: RIFF....WEBP (ID3v2.3 players broadly only support JPEG/PNG; skip raw WebP bytes)
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return null;
  return fallback.toLowerCase().includes('png') ? 'image/png' : 'image/jpeg';
}

function createId3v23ApicFrame(coverBuffer: Buffer, coverMime = 'image/jpeg'): Buffer {
  if (!Buffer.isBuffer(coverBuffer) || coverBuffer.length < 32) return Buffer.alloc(0);
  const safeMime = detectImageMime(coverBuffer, coverMime);
  if (!safeMime) return Buffer.alloc(0);
  // Encoding (0x00 ISO-8859-1), MIME + 0x00, Picture type 0x03 (Front Cover), Description ("Cover" + 0x00), Binary image
  const metaPart = Buffer.concat([
    Buffer.from([0x00]),
    Buffer.from(safeMime, 'ascii'),
    Buffer.from([0x00, 0x03]),
    Buffer.from('Cover', 'ascii'),
    Buffer.from([0x00]),
  ]);
  const payload = Buffer.concat([metaPart, coverBuffer]);
  const header = Buffer.alloc(10);
  header.write('APIC', 0, 4, 'ascii');
  header.writeUInt32BE(payload.length, 4);
  header.writeUInt16BE(0, 8);
  return Buffer.concat([header, payload]);
}

function normalizeYear(raw?: string): string {
  if (!raw) return '';
  const match = String(raw).match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  return match ? match[1] : '';
}

export function buildId3v23Tag(params: {
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  genre?: string;
  year?: string;
  copyright?: string;
  comment?: string;
  coverBuffer?: Buffer | null;
  coverMime?: string;
}): Buffer {
  const frames: Buffer[] = [];
  if (params.title) frames.push(createId3v23TextFrame('TIT2', params.title));
  if (params.artist) frames.push(createId3v23TextFrame('TPE1', params.artist));
  if (params.albumArtist || params.artist) {
    frames.push(createId3v23TextFrame('TPE2', params.albumArtist || params.artist || ''));
  }
  if (params.album) frames.push(createId3v23TextFrame('TALB', params.album));
  if (params.genre) frames.push(createId3v23TextFrame('TCON', params.genre));
  const cleanYear = normalizeYear(params.year);
  if (cleanYear) frames.push(createId3v23TextFrame('TYER', cleanYear));
  if (params.copyright) frames.push(createId3v23TextFrame('TCOP', params.copyright));
  if (params.comment) frames.push(createId3v23CommentFrame(params.comment));
  if (params.coverBuffer && params.coverBuffer.length > 32) {
    const apic = createId3v23ApicFrame(params.coverBuffer, params.coverMime);
    if (apic.length > 0) frames.push(apic);
  }

  const body = Buffer.concat(frames);
  if (body.length === 0) return Buffer.alloc(0);

  const header = Buffer.alloc(10);
  header.write('ID3', 0, 3, 'ascii');
  header[3] = 0x03; // ID3v2.3
  header[4] = 0x00;
  header[5] = 0x00;
  encodeSynchsafe32(body.length).copy(header, 6);

  return Buffer.concat([header, body]);
}

/**
 * Concatenates Jingle FIRST + complete Song SECOND into a single playable MP3
 * with fresh ID3v2.3 metadata & attached cover art. Works on all Node/serverless hosts.
 */
export function concatenateMp3WithId3(params: Mp3ConcatParams): {
  ok: boolean;
  buffer: Buffer;
  durationSec: number;
  jingleApplied: boolean;
  error?: string;
} {
  const songExtracted = extractCleanMp3Frames(params.songBuffer);
  if (!songExtracted.isValidMp3 || songExtracted.framesBuffer.length === 0) {
    return {
      ok: false,
      buffer: Buffer.alloc(0),
      durationSec: 0,
      jingleApplied: false,
      error: 'Source song is not a standard MPEG Layer III (.mp3) stream.',
    };
  }

  let jingleExtracted: Mp3ExtractResult | null = null;
  if (params.jingleBuffer && params.jingleBuffer.length > 0) {
    const parsedJingle = extractCleanMp3Frames(params.jingleBuffer);
    if (parsedJingle.isValidMp3 && parsedJingle.framesBuffer.length > 0) {
      jingleExtracted = parsedJingle;
    }
  }

  const id3 = buildId3v23Tag({
    title: params.title,
    artist: params.artist,
    albumArtist: params.albumArtist || params.artist,
    album: params.album || 'Zedvevo Release',
    genre: params.genre,
    year: params.year,
    copyright: params.copyright || 'Zedvevo',
    comment: params.comment || (jingleExtracted ? 'Zedvevo Branded Audio' : 'Zedvevo Audio'),
    coverBuffer: params.coverBuffer,
    coverMime: params.coverMime,
  });

  const parts: Buffer[] = [];
  if (id3.length > 0) parts.push(id3);
  if (jingleExtracted) parts.push(jingleExtracted.framesBuffer);
  parts.push(songExtracted.framesBuffer);

  const combined = Buffer.concat(parts);
  const durationSec = songExtracted.durationSec + (jingleExtracted ? jingleExtracted.durationSec : 0);

  return {
    ok: true,
    buffer: combined,
    durationSec,
    jingleApplied: Boolean(jingleExtracted),
  };
}

/**
 * Generates a pure-Node valid MPEG-1 Layer III starter jingle (~1.5s, 44.1kHz stereo)
 * when FFmpeg binaries are absent on serverless runtimes.
 */
export function generateStarterMp3Buffer(): Buffer {
  // MPEG-1 Layer III, 128 kbps (idx 9), 44100 Hz (idx 0), padding=0, Joint Stereo
  // Frame size = 417 bytes, duration = 26.122ms/frame -> 58 frames ≈ 1.51s
  const frameSize = 417;
  const frameCount = 58;
  const frames: Buffer[] = [];
  for (let i = 0; i < frameCount; i++) {
    const frame = Buffer.alloc(frameSize, 0);
    frame[0] = 0xff;
    frame[1] = 0xfb; // MPEG1, Layer3, no CRC
    frame[2] = 0x90; // 128kbps, 44100Hz, padding=0
    frame[3] = 0x64; // Joint Stereo
    frames.push(frame);
  }
  const tag = buildId3v23Tag({
    title: 'Zedvevo Official Jingle',
    artist: 'Zedvevo',
    album: 'Zedvevo Brand Audio',
    comment: 'Zedvevo Intro Jingle',
  });
  return Buffer.concat([tag, ...frames]);
}
