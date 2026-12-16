/**
 * One screenshot per message (specs/support-inbox.md draft 9, 4.11): the
 * checks on upload and the rebuild from an allowlist. All of it runs on the
 * server; the browser's type and file name are never read.
 *
 * - The type comes from the first bytes: the PNG signature or a JPEG
 *   start-of-image marker. Anything else is "PNG or JPG only".
 * - The size comes from the header (PNG's IHDR, the JPEG frame header):
 *   zero, or over 4,096 pixels on a side, is refused.
 * - The file is rebuilt from an allowlist of its own parts. A file that does
 *   not parse cleanly is refused, never stored as received.
 *
 * Nothing is decoded or re-encoded: no image library runs here (Q10). Web
 * Crypto gives the sha256s, and DecompressionStream inflates a PNG's colour
 * profile to match it against the list.
 */

import { ALLOWED_PROFILES } from './iccProfiles';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_SIDE = 4096;
/** A colour profile inflated past this is refused (a small chunk can inflate to a great deal). */
const MAX_PROFILE_BYTES = 1024 * 1024;
/** Real files have far fewer parts; a file built of millions of tiny ones
 *  is refused before it can use up memory (AUDIT inbox-3 r1 L2). */
const MAX_PNG_CHUNKS = 10_000;
const MAX_JPEG_SEGMENTS = 2_000;

export type ImageKind = 'png' | 'jpg';
export type CleanImage = { kind: ImageKind; bytes: Uint8Array; width: number; height: number; orientation: number; sha256: string };
/** too_large: over 5 MB; not_image: not a PNG or JPEG; bad_size: zero or over 4,096 on a side; unreadable: does not parse cleanly. */
export type ImageRefusal = 'too_large' | 'not_image' | 'bad_size' | 'unreadable';
export type CleanResult = { ok: true; image: CleanImage } | { ok: false; reason: ImageRefusal };

const refuse = (reason: ImageRefusal): CleanResult => ({ ok: false, reason });

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The type from the first bytes, or null. */
export function sniff(b: Uint8Array): ImageKind | null {
  if (b.length >= 8 && PNG_SIGNATURE.every((v, i) => b[i] === v)) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

/** Checks a file and rebuilds it from the allowlist. */
export async function cleanImage(input: Uint8Array, allowedProfiles: ReadonlySet<string> = ALLOWED_PROFILES): Promise<CleanResult> {
  if (input.byteLength > MAX_IMAGE_BYTES) return refuse('too_large');
  const kind = sniff(input);
  if (kind === null) return refuse('not_image');
  const r = kind === 'png' ? await cleanPng(input, allowedProfiles) : await cleanJpeg(input, allowedProfiles);
  if (!r.ok) return r;
  return { ok: true, image: { kind, ...r.parts, sha256: await sha256Hex(r.parts.bytes) } };
}

type Parts = { bytes: Uint8Array; width: number; height: number; orientation: number };
type PartsResult = { ok: true; parts: Parts } | { ok: false; reason: ImageRefusal };
const unreadable: PartsResult = { ok: false, reason: 'unreadable' };
const badSize: PartsResult = { ok: false, reason: 'bad_size' };
const sideOk = (n: number) => n >= 1 && n <= MAX_SIDE;

// ---------------------------------------------------------------------------
// PNG.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(b: Uint8Array, start = 0, end = b.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];

/** Bit depths each colour type allows. */
const DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
/** Chunks before PLTE and IDAT, each at most once. */
const EARLY = new Set(['gAMA', 'cHRM', 'sRGB', 'iCCP']);

async function cleanPng(b: Uint8Array, allowed: ReadonlySet<string>): Promise<PartsResult> {
  const keep: Uint8Array[] = [b.subarray(0, 8)];
  const seen = new Set<string>();
  let width = 0;
  let height = 0;
  let colorType = -1;
  let paletteEntries = 0;
  let idatOpen = false;
  let idatClosed = false;
  let ended = false;
  let i = 8;
  let chunks = 0;
  while (!ended) {
    if (++chunks > MAX_PNG_CHUNKS || i + 12 > b.length) return unreadable;
    const len = u32(b, i);
    if (len > b.length - i - 12) return unreadable;
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    if (!/^[A-Za-z]{4}$/.test(type)) return unreadable;
    const start = i + 8;
    const end = start + len;
    if (crc32(b, i + 4, end) !== u32(b, end)) return unreadable;
    const whole = b.subarray(i, end + 4);
    const data = b.subarray(start, end);
    i = end + 4;
    if (keep.length === 1 && type !== 'IHDR') return unreadable;
    if (idatOpen && type !== 'IDAT') idatClosed = true;
    const once = type === 'IHDR' || type === 'PLTE' || type === 'tRNS' || EARLY.has(type);
    if (once) {
      if (seen.has(type)) return unreadable;
      seen.add(type);
    }
    if (EARLY.has(type) && (seen.has('PLTE') || idatOpen)) return unreadable;
    switch (type) {
      case 'IHDR': {
        if (len !== 13) return unreadable;
        width = u32(data, 0);
        height = u32(data, 4);
        const depth = data[8];
        colorType = data[9];
        if (!(DEPTHS[colorType] ?? []).includes(depth) || data[10] !== 0 || data[11] !== 0 || data[12] > 1) return unreadable;
        if (!sideOk(width) || !sideOk(height)) return badSize;
        keep.push(whole);
        break;
      }
      case 'PLTE':
        if (len === 0 || len % 3 !== 0 || len > 768 || idatOpen || colorType === 0 || colorType === 4) return unreadable;
        paletteEntries = len / 3;
        keep.push(whole);
        break;
      case 'tRNS': {
        const most = colorType === 0 ? 2 : colorType === 2 ? 6 : colorType === 3 ? paletteEntries : 0;
        if (idatOpen || len === 0 || len > most || (colorType !== 3 && len !== most) || (colorType === 3 && !seen.has('PLTE'))) return unreadable;
        keep.push(whole);
        break;
      }
      case 'gAMA':
        if (len !== 4) return unreadable;
        keep.push(whole);
        break;
      case 'cHRM':
        if (len !== 32) return unreadable;
        keep.push(whole);
        break;
      case 'sRGB':
        if (len !== 1 || data[0] > 3) return unreadable;
        keep.push(whole);
        break;
      case 'iCCP': {
        const profile = await pngProfile(data);
        if (profile === null) return unreadable;
        // Kept under a fixed name: the chunk's own name is free text (L4).
        if (allowed.has(await sha256Hex(profile))) keep.push(namedIccp(data.subarray(data.indexOf(0) + 2)));
        break;
      }
      case 'IDAT':
        if (idatClosed) return unreadable;
        idatOpen = true;
        keep.push(whole);
        break;
      case 'IEND':
        if (len !== 0) return unreadable;
        keep.push(whole);
        ended = true;
        break;
      default:
        // An unknown critical chunk (upper-case first letter) changes what
        // the picture means: refuse. Every ancillary one is dropped.
        if (type[0] >= 'A' && type[0] <= 'Z') return unreadable;
    }
  }
  if (!idatOpen || (colorType === 3 && !seen.has('PLTE'))) return unreadable;
  return { ok: true, parts: { bytes: concat(keep), width, height, orientation: 1 } };
}

/** An iCCP chunk with the name "ICC Profile", method 0, and the given zlib data. */
function namedIccp(zlibData: Uint8Array): Uint8Array {
  const head = [0x69, 0x43, 0x43, 0x50, ...'ICC Profile'.split('').map((c) => c.charCodeAt(0)), 0, 0];
  const out = new Uint8Array(12 + head.length - 4 + zlibData.length);
  const len = out.length - 12;
  out.set([len >>> 24, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff], 0);
  out.set(head, 4);
  out.set(zlibData, 4 + head.length);
  const crc = crc32(out, 4, out.length - 4);
  out.set([crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff], out.length - 4);
  return out;
}

/** An iCCP chunk's profile: a 1 to 79 byte name, a zero, method 0, zlib data. */
async function pngProfile(data: Uint8Array): Promise<Uint8Array | null> {
  const nul = data.indexOf(0);
  if (nul < 1 || nul > 79 || data[nul + 1] !== 0) return null;
  return inflateCapped(data.subarray(nul + 2), MAX_PROFILE_BYTES);
}

async function inflateCapped(data: Uint8Array, cap: number): Promise<Uint8Array | null> {
  try {
    const source = new Response(new Uint8Array(data)).body;
    if (!source) return null;
    const reader = source.pipeThrough(new DecompressionStream('deflate')).getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > cap) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
    return size === 0 ? null : concat(parts);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// JPEG.

/** The fixed JFIF header every rebuilt JPEG starts with: version 1.1, no
 *  units, 1:1 pixels, no thumbnail. */
const JFIF = new Uint8Array([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);

const startsWith = (b: Uint8Array, s: string) => b.length >= s.length && [...s].every((ch, k) => b[k] === ch.charCodeAt(0));

async function cleanJpeg(b: Uint8Array, allowed: ReadonlySet<string>): Promise<PartsResult> {
  const body: Uint8Array[] = [];
  const icc: Array<{ seq: number; count: number; data: Uint8Array; whole: Uint8Array }> = [];
  let app14: Uint8Array | null = null;
  let orientation = 1;
  let frame = false;
  let scans = 0;
  let width = 0;
  let height = 0;
  let i = 2;
  let segments = 0;
  for (;;) {
    if (++segments > MAX_JPEG_SEGMENTS || i + 2 > b.length || b[i] !== 0xff) return unreadable;
    while (i + 2 < b.length && b[i + 1] === 0xff) i++; // fill bytes
    const m = b[i + 1];
    if (m === 0xd9) break; // EOI: anything after it is dropped
    // Standalone markers have no place outside a scan.
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0x00) return unreadable;
    if (i + 4 > b.length) return unreadable;
    const len = u16(b, i + 2);
    if (len < 2 || i + 2 + len > b.length) return unreadable;
    const whole = b.subarray(i, i + 2 + len);
    const data = b.subarray(i + 4, i + 2 + len);
    const next = i + 2 + len;
    if (m >= 0xe0 && m <= 0xef) {
      if (m === 0xe1 && startsWith(data, 'Exif\0\0')) orientation = exifOrientation(data.subarray(6)) ?? orientation;
      else if (m === 0xe2 && startsWith(data, 'ICC_PROFILE\0') && data.length > 14) icc.push({ seq: data[12], count: data[13], data: data.subarray(14), whole });
      else if (m === 0xee && len === 14 && startsWith(data, 'Adobe') && app14 === null) app14 = whole;
      i = next; // every other APP segment is dropped
      continue;
    }
    if (m === 0xfe) {
      i = next; // COM
      continue;
    }
    if (m === 0xdb || m === 0xc4 || m === 0xdd) {
      if (m === 0xdd && len !== 4) return unreadable;
      body.push(whole);
      i = next;
      continue;
    }
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (frame || scans > 0 || len < 8) return unreadable;
      const components = data[5];
      if (components < 1 || components > 4 || len !== 8 + 3 * components) return unreadable;
      height = u16(data, 1);
      width = u16(data, 3);
      if (!sideOk(width) || !sideOk(height)) return badSize;
      frame = true;
      body.push(whole);
      i = next;
      continue;
    }
    if (m === 0xda) {
      if (!frame || len < 6) return unreadable;
      // The entropy-coded data runs to the next marker that is neither a
      // stuffed zero nor a restart marker.
      let j = next;
      for (;;) {
        if (j + 1 >= b.length) return unreadable;
        if (b[j] !== 0xff) {
          j++;
          continue;
        }
        const n = b[j + 1];
        if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) j += 2;
        else if (n === 0xff) j++;
        else break;
      }
      scans++;
      body.push(b.subarray(i, j));
      i = j;
      continue;
    }
    return unreadable; // any other marker
  }
  if (!frame || scans === 0) return unreadable;
  const out: Uint8Array[] = [b.subarray(0, 2), JFIF];
  if (app14) out.push(app14);
  const profile = assembleIcc(icc);
  if (profile && allowed.has(await sha256Hex(profile))) for (const part of [...icc].sort((x, y) => x.seq - y.seq)) out.push(part.whole);
  for (const part of body) out.push(part);
  out.push(new Uint8Array([0xff, 0xd9]));
  return { ok: true, parts: { bytes: concat(out), width, height, orientation } };
}

/** An ICC profile split over APP2 segments, each numbered 1 to count, or null. */
function assembleIcc(parts: Array<{ seq: number; count: number; data: Uint8Array }>): Uint8Array | null {
  if (parts.length === 0) return null;
  const count = parts[0].count;
  if (count !== parts.length || parts.some((p) => p.count !== count)) return null;
  const sorted = [...parts].sort((x, y) => x.seq - y.seq);
  if (sorted.some((p, k) => p.seq !== k + 1)) return null;
  return concat(sorted.map((p) => p.data));
}

/** The EXIF orientation (1 to 8) from a TIFF block, or null. */
export function exifOrientation(t: Uint8Array): number | null {
  if (t.length < 8) return null;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const r16 = (o: number) => (le ? t[o] | (t[o + 1] << 8) : (t[o] << 8) | t[o + 1]);
  const r32 = (o: number) => (le ? (t[o] | (t[o + 1] << 8) | (t[o + 2] << 16) | (t[o + 3] << 24)) >>> 0 : u32(t, o));
  if (r16(2) !== 42) return null;
  const ifd = r32(4);
  if (ifd + 2 > t.length) return null;
  const n = r16(ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + 12 * k;
    if (e + 12 > t.length) return null;
    if (r16(e) !== 0x0112) continue;
    if (r16(e + 2) !== 3 || r32(e + 4) !== 1) return null;
    const v = r16(e + 8);
    return v >= 1 && v <= 8 ? v : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Shared.

/** A request body read as a stream and counted as it comes, never past the
 *  cap: one byte more stops the read and refuses. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, cap: number): Promise<Uint8Array | 'too_large' | null> {
  if (!body) return null;
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > cap) {
      await reader.cancel().catch(() => {});
      return 'too_large';
    }
    parts.push(value);
  }
  return concat(parts);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

export async function sha256Hex(b: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(b)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}
