/**
 * Reads Aseprite files (.aseprite, .ase) in the browser (editor parity part 2,
 * item 1, slice S1; HQ 2026-12-20-094 and -103; specs/editor-parity-2.md
 * section 1). Follows Aseprite's own spec (aseprite/aseprite
 * docs/ase-file-specs.md) and flattens every frame to one RGBA image:
 *
 * - The header; every frame with its duration (0 takes the header's speed,
 *   then 100 ms).
 * - Layer chunks (normal and group; tilemap is refused in this version);
 *   Cel chunks of type 0 (raw), 1 (linked) and 2 (compressed); type 3
 *   (tilemap) is refused.
 * - Color depths 32 (RGBA), 16 (grayscale) and 8 (indexed, through the new
 *   palette chunk or the old 0x0004 and 0x0011, with the transparent index).
 * - Layer opacity (header flag 1), cel opacity, z-index, and groups drawn
 *   on their own first when the header says so (flag 2).
 * - Tags with their direction and repeat. Unknown chunks are skipped by
 *   their size.
 *
 * Flattening: visible layers only, bottom to top, every blend mode drawn as
 * Normal (src/lib/compositor.ts, Aseprite's own Normal in whole numbers).
 * Hidden and reference layers are left out, and other blend modes named,
 * in the sprite's notes. A clear pixel comes back as all zero.
 *
 * The file comes from outside, so every size is checked before it is used
 * (ASE_LIMITS): the file, the frames, the canvas, the layers, the chunks,
 * a cel's sides, group depth and tags. Before anything is inflated or
 * drawn, each frame's drawing is planned and two totals are counted
 * (AUDIT 2026-12-20-116): memory (the cels' images, the RGBA copies of
 * indexed and grayscale cels, one buffer per group depth, and the frames)
 * and work (the pixels each frame's cels cover on the canvas, plus each
 * group's area twice). Only the part of a cel on the canvas is drawn or
 * converted, a group draws only where its layers do and is skipped when
 * empty, and a converted cel is reused by its links. Each cel inflates to
 * exactly its size, fed in slices, so a zlib bomb stops at once. Any
 * problem becomes an error code with a message; the reader never throws.
 * Callers that read on the page should still run it in a Worker with a
 * timeout (S2).
 *
 * A linked cel draws its source's image at its own place and opacity, as
 * Aseprite's decoder does when they differ (aseprite_decoder.cpp,
 * readCelChunk). The z-index order counts groups in the layer index (the
 * spec's NOTE.2 and NOTE.5).
 *
 * Layers L4 (HQ 2026-12-23-061): with `layers`, the sprite also carries
 * every layer's cels, hidden and reference layers included, each as its
 * whole image in RGBA at its place, so the editor can open the file with
 * its layers (src/lib/asepriteLayers.ts). Linked cels share their source's
 * image. Each layer also gives its lock (Aseprite's "editable" flag), its
 * parent group and the text of its User Data, which is where SpriteBrew's
 * own marks are kept; a User Data chunk belongs to a layer as Aseprite's
 * decoder decides. The images kept, and the RGBA copies of indexed and
 * grayscale ones, are counted with the rest before anything is inflated.
 *
 * Inflating uses the browser's DecompressionStream('deflate'), the zlib
 * format a cel holds; no dependency. Pure apart from that, which callers
 * may replace; tested in node by scripts/aseprite-reader-test.mjs.
 */

import { ASE_ERROR_WORDS, NOTE_KINDS, type AseErrorCode, type AseNoteKind } from './asepriteWords';
import { clipToCanvas, drawRegion, mulUn8, type Rect } from './compositor';
import type { AseTagDirection } from './asepriteWriter';

// ---- The caps (HQ 2026-12-20-103: named in the PR) ----
export const ASE_LIMITS = {
  /** The file itself: 50 MiB (the spec's cap). */
  maxFileBytes: 50 * 1024 * 1024,
  /** Frames: 256 (the spec's cap). */
  maxFrames: 256,
  /** The canvas's width and height: 1024 each, the editor's own image cap. */
  maxSide: 1024,
  /** Layers, groups included: 256. */
  maxLayers: 256,
  /** Chunks in the whole file: 65,536. */
  maxChunks: 65536,
  /** Memory in all: the cels' images, their RGBA copies for indexed and
   *  grayscale sprites, the groups' buffers and the flattened frames,
   *  counted before anything is inflated or drawn: 256 MiB. */
  maxDecodedBytes: 256 * 1024 * 1024,
  /** A cel's width and height: 4096 each (a cel may reach past the canvas). */
  maxCelSide: 4096,
  /** Groups inside groups: 16 deep. */
  maxGroupDepth: 16,
  /** Tags: 256. */
  maxTags: 256,
  /** Frames times the canvas, in pixels, checked from the header before
   *  anything else is read. The default never binds (256 frames of 1024 by
   *  1024); the import passes its sheet budget (AUDIT 2026-12-21-010, M1). */
  maxFramePixels: 256 * 1024 * 1024,
  /** Drawing work in all, counted before drawing: the pixels each frame's
   *  cels cover on the canvas, plus twice each group's area (clear and lay
   *  down): 128 Mi pixel blends (AUDIT 2026-12-20-116, H1 to H3). */
  maxWorkPixels: 128 * 1024 * 1024,
} as const;
export type AseLimits = { -readonly [K in keyof typeof ASE_LIMITS]: number };

export type { AseErrorCode, AseNoteKind } from './asepriteWords';
export { ASE_ERROR_WORDS } from './asepriteWords';

export interface AseReadFrame {
  durationMs: number;
  /** width by height RGBA, flattened. */
  pixels: Uint8ClampedArray;
}
export interface AseReadTag {
  name: string;
  from: number;
  to: number;
  direction: AseTagDirection;
  /** 0 plays forever. */
  repeat: number;
  /** Its color in Aseprite's timeline: its User Data color (1.3), else the
   *  older color in the tag itself; absent when black (Layers L4). */
  color?: [number, number, number];
}
export interface AseReadLayer {
  name: string;
  kind: 'normal' | 'group' | 'tilemap';
  /** Shown: its own eye and every group above it. */
  visible: boolean;
  /** Drawn into the frames: shown, and neither a reference layer nor inside
   *  a reference group. The import names drawn layers when it flattens. */
  drawn: boolean;
  reference: boolean;
  background: boolean;
  /** Aseprite's blend mode number; 0 is Normal. A group's is 0 unless the
   *  header says groups are drawn on their own (flag 2), as drawn. */
  blend: number;
  /** As drawn: 255 when the header says layer opacity is not valid, and for
   *  a group unless groups are drawn on their own. */
  opacity: number;
  level: number;
  /** The group it sits in (an index into layers), or -1 (Layers L4). */
  parent: number;
  /** Aseprite's "editable" flag, on it and every group above it: false
   *  means locked (Layers L4). */
  editable: boolean;
  /** The text of the layer's User Data, if any: where SpriteBrew writes its
   *  marks, in a User Data chunk right after the layer's (Layers L4). */
  userData?: string;
}
/** One layer's cel on one frame, kept by a read with `layers` (Layers L4). */
export interface AseReadCel {
  /** Where the image's top left sits on the canvas; it may reach past it. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The whole image, w by h RGBA (indexed and grayscale converted through
   *  the frame's palette). Shared, never to be changed: linked cels, and
   *  cels of one image under one palette, hold the same array. */
  image: Uint8ClampedArray;
  /** Which image it shows: equal for a linked cel and its source. */
  source: number;
  /** The cel's own opacity, 0 to 255. */
  opacity: number;
  /** Aseprite 1.3's z-index: where it is drawn among the layers, relative
   *  to its own layer (0 for its own place). */
  z: number;
}
export type AseNoteCode = 'hidden-left-out' | 'reference-left-out' | 'blend-as-normal' | 'tags-left-out';
export interface AseNote {
  code: AseNoteCode;
  names: string[];
}
export interface AseSprite {
  width: number;
  height: number;
  colorDepth: 8 | 16 | 32;
  /** How many slices the file has, when it has any (Layers L4: the editor's
   *  download does not keep them). */
  slices?: number;
  /** The first frame's palette as the file holds it, entry by entry, with
   *  repeats, clear entries and alpha (Layers L4: written back by the
   *  editor's download). Only on a layered read; absent when the file has
   *  none. */
  paletteEntries?: [number, number, number, number][];
  /** The header's pixel width and height, when not 1:1 (Layers L4: the
   *  download writes square pixels). */
  pixelRatio?: [number, number];
  /** The kinds of object holding User Data the editor does not keep: text,
   *  a color or properties on the sprite, a cel or a layer (other than
   *  SpriteBrew's marks), or text or properties on a tag (AUDIT R2-L1), in
   *  DESIGN's order (2026-12-24-027 item 2). Absent when none. */
  userDataNotes?: AseNoteKind[];
  frames: AseReadFrame[];
  tags: AseReadTag[];
  layers: AseReadLayer[];
  notes: AseNote[];
  /** The file's own palette, as '#rrggbb' in its order: the first frame's,
   *  with see-through entries and an indexed file's transparent index left
   *  out, and each color once. Absent when the file has none. For "Use this
   *  file's palette as the project palette" (project palette, slice P3). */
  palette?: string[];
  /** With `layers` only: by frame, then by layer (groups included, always
   *  null), each layer's cel or null (Layers L4). */
  cels?: (AseReadCel | null)[][];
}
export type AseReadResult = { ok: true; sprite: AseSprite } | { ok: false; error: AseErrorCode; message: string };

/** Inflates a zlib stream to exactly expectedBytes, or gives null. */
export type ZlibInflate = (data: Uint8Array, expectedBytes: number) => Promise<Uint8Array | null>;
/** What a read cost, filled in when a caller passes one (tests and audits). */
export interface AseReadStats {
  /** The drawing work counted before drawing. */
  plannedWork: number;
  /** The work counted for starting each compressed cel's inflater. */
  inflateWork: number;
  /** The pixels actually blended or cleared: each cel's drawn part, and each group's area twice. */
  drawnPixels: number;
  /** The pixels of indexed or grayscale cels converted to RGBA. */
  convertedPixels: number;
}
export interface AseReadOptions {
  /** null: no inflater (files with compressed cels are refused). */
  inflate?: ZlibInflate | null;
  limits?: Partial<AseLimits>;
  stats?: AseReadStats;
  /** Also keep every layer's cels (AseSprite.cels), for the editor's open
   *  with layers (Layers L4). Off for Upload & Slice, which flattens. */
  layers?: boolean;
}

/** The work one compressed cel costs before a pixel is drawn: starting an
 *  inflater, counted as this many pixel blends (REV 2026-12-20-129: 65,280
 *  compressed 1 by 1 cels took 2.2 s in desktop Chromium, uncounted). */
export const INFLATE_CEL_WORK = 4096;

/** Compressed bytes handed to the inflater at a time (AUDIT 2026-12-20-116, M2). */
export const INFLATE_SLICE = 16 * 1024;

/**
 * The browser's inflater. The compressed bytes go in 16 KiB slices, each
 * written only after the output so far has been read, and writing stops
 * once the output passes expectedBytes. So a zlib bomb costs at most one
 * slice's output in memory: Chrome inflates a whole Blob before the first
 * read resolves (AUDIT -116, M2: 1.2 GB for a 1 MB file). Null when
 * DecompressionStream is missing, the stream is damaged, or its length is
 * not exactly expectedBytes.
 */
export const inflateZlib: ZlibInflate = async (data, expectedBytes) => {
  if (typeof DecompressionStream !== 'function') return null;
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  let stop = false;
  const feed = (async () => {
    for (let i = 0; i < data.length && !stop; i += INFLATE_SLICE) {
      await writer.write(new Uint8Array(data.subarray(i, Math.min(data.length, i + INFLATE_SLICE))));
    }
    if (!stop) await writer.close();
  })().catch(() => undefined);
  const out = new Uint8Array(expectedBytes);
  let n = 0;
  let ok = true;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > expectedBytes) { ok = false; break; }
      out.set(value, n);
      n += value.length;
    }
  } catch {
    ok = false;
  }
  stop = true;
  if (!ok) {
    await reader.cancel().catch(() => undefined);
    await writer.abort().catch(() => undefined);
  }
  await feed;
  return ok && n === expectedBytes ? out : null;
};

// ---- Internals ----
class AseError extends Error {
  constructor(readonly code: AseErrorCode) {
    super(code);
  }
}
const fail = (code: AseErrorCode): AseReadResult => ({ ok: false, error: code, message: ASE_ERROR_WORDS[code] });

const MAGIC = 0xa5e0;
const FRAME_MAGIC = 0xf1fa;
const HEADER = 128;
const FRAME_HEADER = 16;
const CHUNK_HEADER = 6;
const DIRECTIONS: AseTagDirection[] = ['forward', 'reverse', 'pingpong', 'pingpong_reverse'];

/** A reader over [pos, end) that refuses to read past end. */
class Cursor {
  private readonly dv: DataView;
  constructor(private readonly b: Uint8Array, public p: number, private readonly end: number, private readonly code: AseErrorCode = 'bad-chunk') {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  private need(n: number) {
    if (this.p + n > this.end) throw new AseError(this.code);
  }
  get left(): number {
    return this.end - this.p;
  }
  u8(): number { this.need(1); return this.b[this.p++]; }
  u16(): number { this.need(2); const v = this.dv.getUint16(this.p, true); this.p += 2; return v; }
  i16(): number { this.need(2); const v = this.dv.getInt16(this.p, true); this.p += 2; return v; }
  u32(): number { this.need(4); const v = this.dv.getUint32(this.p, true); this.p += 4; return v; }
  skip(n: number): void { this.need(n); this.p += n; }
  bytes(n: number): Uint8Array { this.need(n); const v = this.b.subarray(this.p, this.p + n); this.p += n; return v; }
  str(): string { const n = this.u16(); return new TextDecoder('utf-8').decode(this.bytes(n)); }
}

interface Layer {
  name: string;
  flags: number;
  kind: 'normal' | 'group' | 'tilemap';
  level: number;
  blend: number;
  opacity: number;
  parent: number;
  userData?: string;
}
interface Cel {
  layer: number;
  x: number;
  y: number;
  opacity: number;
  z: number;
  kind: 0 | 1 | 2;
  w: number;
  h: number;
  data: Uint8Array | null;
  link: number;
  image: Uint8Array | null;
}
type Palette = Uint8Array; // 256 RGBA entries; alpha 0 where unset

interface Parsed {
  width: number;
  height: number;
  depth: 8 | 16 | 32;
  flags: number;
  transparent: number;
  layers: Layer[];
  frames: { durationMs: number; cels: Map<number, Cel>; palette: Palette }[];
  rawTags: { name: string; from: number; to: number; dir: number; repeat: number; color: [number, number, number] }[];
  /** Slice chunks seen (Layers L4: the editor's download names what it
   *  does not keep). */
  slices: number;
  pixelRatio: [number, number];
  userDataNotes: Set<AseNoteKind>;
  /** Frame 1's palette size, as Aseprite reads it, and the entries its
   *  chunks set (Layers L4). */
  paletteSize: number;
  paletteSet: Uint8Array;
}

/** Reads a new palette chunk into `pal`, marking each entry it sets in
 *  `set` when given; returns the chunk's size field (0: unchanged). */
function readPaletteNew(c: Cursor, pal: Palette, set?: Uint8Array): number {
  const size = c.u32();
  const first = c.u32();
  const last = c.u32();
  c.skip(8);
  if (last < first) return size;
  if ((last - first + 1) * 6 > c.left) throw new AseError('bad-chunk');
  for (let i = first; i <= last; i++) {
    const flags = c.u16();
    const r = c.u8(), g = c.u8(), b = c.u8(), a = c.u8();
    if (flags & 1) c.str();
    if (i < 256) {
      pal.set([r, g, b, a], i * 4);
      if (set) set[i] = 1;
    }
  }
  return size;
}

/** The first `n` palette entries as read, repeats, clear entries and alpha
 *  kept: what the editor's download writes back (Layers L4, AUDIT p2 L2).
 *  An entry no chunk set is black and opaque, as Aseprite has it. */
function paletteEntries(pal: Palette, n: number, set: Uint8Array): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) out.push(set[i] ? [pal[i * 4], pal[i * 4 + 1], pal[i * 4 + 2], pal[i * 4 + 3]] : [0, 0, 0, 255]);
  return out;
}

/** The palette's colors as '#rrggbb', in order: see-through entries and an
 *  indexed sprite's transparent index left out, each color once. */
function paletteColors(pal: Palette | undefined, depth: 8 | 16 | 32, transparent: number): string[] {
  const out: string[] = [];
  if (!pal) return out;
  const seen = new Set<string>();
  for (let i = 0; i < 256; i++) {
    if (pal[i * 4 + 3] === 0 || (depth === 8 && i === transparent)) continue;
    const hex = '#' + [pal[i * 4], pal[i * 4 + 1], pal[i * 4 + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    if (seen.has(hex)) continue;
    seen.add(hex);
    out.push(hex);
  }
  return out;
}

/** Reads an old palette chunk into `pal`, marking each entry it sets in
 *  `set` when given; returns how far it reached. */
function readPaletteOld(c: Cursor, pal: Palette, sixBits: boolean, set?: Uint8Array): number {
  const packets = c.u16();
  let index = 0;
  const scale = (v: number) => (sixBits ? ((v & 63) << 2) | ((v & 63) >> 4) : v);
  for (let k = 0; k < packets; k++) {
    index += c.u8();
    let n = c.u8();
    if (n === 0) n = 256;
    for (let i = 0; i < n; i++, index++) {
      const r = c.u8(), g = c.u8(), b = c.u8();
      if (index < 256) {
        pal.set([scale(r), scale(g), scale(b), 255], index * 4);
        if (set) set[index] = 1;
      }
    }
  }
  return Math.min(index, 256);
}

function parse(bytes: Uint8Array, L: AseLimits): Parsed {
  if (bytes.length < 6) throw new AseError('not-aseprite');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint16(4, true) !== MAGIC) throw new AseError('not-aseprite');
  if (bytes.length < HEADER) throw new AseError('truncated');
  const h = new Cursor(bytes, 0, HEADER);
  const fileSize = h.u32();
  h.u16();
  const frameCount = h.u16();
  const width = h.u16();
  const height = h.u16();
  const depth = h.u16();
  const flags = h.u32();
  const speed = h.u16();
  h.skip(8);
  const transparent = h.u8();
  h.skip(3);
  // The header's color count (0 means 256), capped where it is read, as
  // a palette here holds 256 (AUDIT p2 r2 R2-L1).
  const headerColors = Math.min(h.u16() || 256, 256);
  const pixelRatio: [number, number] = [h.u8(), h.u8()];
  if (depth !== 8 && depth !== 16 && depth !== 32) throw new AseError('bad-depth');
  if (width < 1 || height < 1 || width > L.maxSide || height > L.maxSide) throw new AseError('too-large-canvas');
  if (frameCount > L.maxFrames) throw new AseError('too-many-frames');
  if (frameCount * width * height > L.maxFramePixels) throw new AseError('too-much-data');
  if (frameCount < 1 || fileSize < HEADER) throw new AseError('bad-chunk');
  if (fileSize > bytes.length) throw new AseError('truncated');
  const end = fileSize;

  const layers: Layer[] = [];
  const groupAt: number[] = [];
  const frames: Parsed['frames'] = [];
  const rawTags: Parsed['rawTags'] = [];
  let slices = 0;
  // Frame 1's palette size and the entries its chunks set, as Aseprite's
  // decoder keeps them (aseprite_decoder.cpp): it starts at the header's
  // color count (0 means 256), black and opaque; a new palette chunk with a
  // size sets the size, an old one grows it to what it reaches. 0 here: no
  // palette chunk in frame 1 (Layers L4, AUDIT p2 L2).
  let paletteSize = 0;
  const paletteSet = new Uint8Array(256);
  let palette: Palette = new Uint8Array(256 * 4);
  let chunks = 0;
  // The layer a User Data chunk would belong to, as Aseprite's decoder keeps
  // it (aseprite_decoder.cpp, last_object_with_user_data): set by a layer,
  // cleared by a cel, tags, a slice or a tileset, kept by anything else and
  // across frames (Layers L4). What the rest belongs to only matters for
  // userDataNotes: `owner` is the kind of the last object, and after a tags
  // chunk each User Data chunk goes to the next tag in turn.
  let lastLayer = -1;
  let owner: 'sprite' | 'layer' | 'cel' | 'tag' | 'other' = 'sprite';
  let tagCursor = -1;
  const userDataNotes = new Set<AseNoteKind>();
  let off = HEADER;
  for (let fi = 0; fi < frameCount; fi++) {
    if (off + FRAME_HEADER > end) throw new AseError('truncated');
    const fh = new Cursor(bytes, off, end);
    const frameLen = fh.u32();
    if (fh.u16() !== FRAME_MAGIC) throw new AseError('bad-chunk');
    const oldCount = fh.u16();
    const duration = fh.u16();
    fh.skip(2);
    const newCount = fh.u32();
    if (frameLen < FRAME_HEADER || off + frameLen > end) throw new AseError('bad-chunk');
    const count = newCount !== 0 ? newCount : oldCount;
    if (count * CHUNK_HEADER > frameLen - FRAME_HEADER) throw new AseError('bad-chunk');
    chunks += count;
    if (chunks > L.maxChunks) throw new AseError('too-many-chunks');

    const frameEnd = off + frameLen;
    const cels = new Map<number, Cel>();
    const oldPalettes: { c: Cursor; six: boolean }[] = [];
    let newPalette = false;
    let p = off + FRAME_HEADER;
    for (let ci = 0; ci < count; ci++) {
      if (p + CHUNK_HEADER > frameEnd) throw new AseError('bad-chunk');
      const ch = new Cursor(bytes, p, frameEnd);
      const size = ch.u32();
      const type = ch.u16();
      if (size < CHUNK_HEADER || p + size > frameEnd) throw new AseError('bad-chunk');
      const c = new Cursor(bytes, p + CHUNK_HEADER, p + size);
      if (type === 0x2005 || type === 0x2018 || type === 0x2022 || type === 0x2023) lastLayer = -1;
      if (type === 0x2004) owner = 'layer';
      else if (type === 0x2005) owner = 'cel';
      else if (type === 0x2022 || type === 0x2023) owner = 'other';
      if (type !== 0x2020 && type !== 0x2018) tagCursor = -1;
      switch (type) {
        case 0x2004: {
          if (layers.length >= L.maxLayers) throw new AseError('too-many-layers');
          const lf = c.u16();
          const lt = c.u16();
          const level = c.u16();
          if (level > L.maxGroupDepth) throw new AseError('too-complex');
          c.skip(4);
          const blend = c.u16();
          const opacity = c.u8();
          c.skip(3);
          const name = c.str();
          if (lt > 2) throw new AseError('bad-chunk');
          const kind = lt === 1 ? 'group' : lt === 2 ? 'tilemap' : 'normal';
          const parent = level > 0 && groupAt[level - 1] !== undefined ? groupAt[level - 1] : -1;
          const index = layers.length;
          layers.push({ name, flags: lf, kind, level, blend, opacity, parent });
          groupAt.length = level;
          if (kind === 'group') groupAt[level] = index;
          lastLayer = index;
          break;
        }
        case 0x2020: {
          // User Data: a layer's text is kept (flag 1), a later one
          // replacing it, as in Aseprite; a tag's color is kept (flag 2).
          // Anything else only sets userDataNotes. A short or damaged chunk
          // is skipped as any unknown chunk is, as before L4.
          if (c.left < 4) break;
          const uf = c.u32();
          let text: string | undefined;
          if ((uf & 1) !== 0 && c.left >= 2) {
            const n = c.u16();
            if (n <= c.left) text = new TextDecoder('utf-8').decode(c.bytes(n));
          }
          const color = (uf & 2) !== 0 && c.left >= 4 ? [c.u8(), c.u8(), c.u8()] as [number, number, number] : null;
          if (tagCursor >= 0) {
            const t = rawTags[tagCursor];
            if (color) t.color = color;
            if (text || (uf & 4) !== 0) userDataNotes.add('tags');
            tagCursor = tagCursor + 1 < rawTags.length ? tagCursor + 1 : -1;
            break;
          }
          if (lastLayer >= 0) {
            if (text !== undefined) layers[lastLayer].userData = text;
            else delete layers[lastLayer].userData;
            const mark = text === 'spritebrew:equipment' || text === 'spritebrew:generated';
            if ((text && !mark) || (uf & 6) !== 0) userDataNotes.add('layers');
            break;
          }
          if (owner !== 'other' && (text || (uf & 6) !== 0)) userDataNotes.add(owner === 'cel' ? 'cels' : owner === 'tag' ? 'tags' : owner === 'layer' ? 'layers' : 'sprite');
          break;
        }
        case 0x2005: {
          const layer = c.u16();
          const x = c.i16();
          const y = c.i16();
          const opacity = c.u8();
          const kind = c.u16();
          const z = c.i16();
          c.skip(5);
          if (kind === 3) throw new AseError('tilemap');
          if (kind === 1) {
            cels.set(layer, { layer, x, y, opacity, z, kind: 1, w: 0, h: 0, data: null, link: c.u16(), image: null });
          } else if (kind === 0 || kind === 2) {
            const w = c.u16();
            const hh = c.u16();
            if (w === 0 || hh === 0) break;
            if (w > L.maxCelSide || hh > L.maxCelSide) throw new AseError('too-complex');
            const need = w * hh * (depth / 8);
            if (kind === 0 && c.left < need) throw new AseError('bad-cel');
            const data = kind === 0 ? c.bytes(need) : c.bytes(c.left);
            cels.set(layer, { layer, x, y, opacity, z, kind, w, h: hh, data, link: 0, image: null });
          } else {
            throw new AseError('bad-cel');
          }
          break;
        }
        case 0x2022:
          slices++;
          break;
        case 0x2018: {
          const n = c.u16();
          if (rawTags.length + n > L.maxTags) throw new AseError('too-complex');
          c.skip(8);
          for (let i = 0; i < n; i++) {
            const from = c.u16();
            const to = c.u16();
            const dir = c.u8();
            const repeat = c.u16();
            c.skip(6);
            const color: [number, number, number] = [c.u8(), c.u8(), c.u8()];
            c.skip(1);
            rawTags.push({ name: c.str(), from, to, dir, repeat, color });
          }
          tagCursor = n > 0 ? rawTags.length - n : -1;
          owner = 'tag';
          break;
        }
        case 0x2019:
          if (!newPalette) palette = palette.slice();
          newPalette = true;
          const n = readPaletteNew(c, palette, fi === 0 ? paletteSet : undefined);
          if (fi === 0) paletteSize = n > 0 ? Math.min(n, 256) : paletteSize || headerColors;
          break;
        case 0x0004:
        case 0x0011:
          oldPalettes.push({ c, six: type === 0x0011 });
          break;
        default:
          break;
      }
      p += size;
    }
    if (!newPalette && oldPalettes.length > 0) {
      palette = palette.slice();
      for (const op of oldPalettes) {
        const n = readPaletteOld(op.c, palette, op.six, fi === 0 ? paletteSet : undefined);
        if (fi === 0) paletteSize = Math.min(Math.max(paletteSize || headerColors, n), 256);
      }
    }
    frames.push({ durationMs: duration > 0 ? duration : speed > 0 ? speed : 100, cels, palette });
    off = frameEnd;
  }
  return { width, height, depth: depth as 8 | 16 | 32, flags, transparent, layers, frames, rawTags, slices, pixelRatio, userDataNotes, paletteSize, paletteSet };
}

/** A whole cel image as RGBA (Layers L4): the inflated bytes themselves for
 *  RGBA sprites, else converted through the palette, as regionRgba does. */
function wholeRgba(src: Cel, depth: 8 | 16 | 32, palette: Palette, transparent: number, background: boolean): Uint8ClampedArray {
  const img = src.image as Uint8Array;
  if (depth === 32) return new Uint8ClampedArray(img.buffer, img.byteOffset, img.length);
  return new Uint8ClampedArray(regionRgba(src, depth, palette, transparent, background, { x: 0, y: 0, w: src.w, h: src.h }).buffer);
}

/**
 * The part of a cel's image that is drawn (r, in the cel's own pixels) as
 * RGBA, through the frame's palette for indexed sprites. Only that part is
 * converted, once per palette and part, and reused (AUDIT -116, H2).
 */
function regionRgba(src: Cel, depth: 8 | 16, palette: Palette, transparent: number, background: boolean, r: Rect): Uint8Array {
  const img = src.image as Uint8Array;
  const out = new Uint8Array(r.w * r.h * 4);
  for (let row = 0; row < r.h; row++) {
    let si = (r.y + row) * src.w + r.x;
    let di = row * r.w * 4;
    for (let col = 0; col < r.w; col++, si++, di += 4) {
      if (depth === 16) {
        const v = img[si * 2];
        out[di] = v; out[di + 1] = v; out[di + 2] = v; out[di + 3] = img[si * 2 + 1];
      } else {
        const idx = img[si];
        if (idx === transparent && !background) continue;
        out[di] = palette[idx * 4]; out[di + 1] = palette[idx * 4 + 1]; out[di + 2] = palette[idx * 4 + 2]; out[di + 3] = palette[idx * 4 + 3];
      }
    }
  }
  return out;
}

/**
 * Follows linked cels back to the cel that holds the image, or null for a
 * broken link: one that points at its own or a later frame, or at a frame
 * with no cel on that layer. Aseprite's decoder skips such a link, so the
 * reader treats it as no cel, on every layer (AUDIT 2026-12-20-118, R2-L2;
 * HQ -126). Each frame's answer is kept, so a chain of links costs one step
 * per frame, not one per link back (R2-L3).
 */
function makeResolver(frames: Parsed['frames']): (fi: number, cel: Cel) => Cel | null {
  const memo = frames.map(() => new Map<number, Cel | null>());
  const resolve = (fi: number, cel: Cel): Cel | null => {
    if (cel.kind !== 1) return cel;
    const known = memo[fi].get(cel.layer);
    if (known !== undefined) return known;
    let found: Cel | null = null;
    if (cel.link < fi) {
      const target = frames[cel.link].cels.get(cel.layer);
      found = target ? resolve(cel.link, target) : null;
    }
    memo[fi].set(cel.layer, found);
    return found;
  };
  return resolve;
}

// A frame's drawing plan: made before anything is inflated or drawn, so its
// work and memory are counted first (AUDIT -116, H1 to H3).
interface CelOp {
  kind: 'cel';
  src: Cel;
  /** On the canvas, clipped. */
  dst: Rect;
  /** Where dst starts in the cel's own pixels. */
  sx: number;
  sy: number;
  opacity: number;
  background: boolean;
}
interface GroupOp {
  kind: 'group';
  depth: number;
  /** The union of what the group draws, on the canvas. */
  rect: Rect;
  opacity: number;
  ops: Op[];
}
type Op = CelOp | GroupOp;

const union = (a: Rect, b: Rect): Rect => {
  if (a.w === 0) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/** Merges caller limits, keeping only finite positive numbers (AUDIT -116, L3). */
function limitsFrom(extra: Partial<AseLimits> | undefined): AseLimits {
  const L: AseLimits = { ...ASE_LIMITS };
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (k in ASE_LIMITS && typeof v === 'number' && Number.isFinite(v) && v > 0) (L as Record<string, number>)[k] = v;
  }
  return L;
}

async function readInner(bytes: Uint8Array, opts: AseReadOptions): Promise<AseReadResult> {
  const L = limitsFrom(opts.limits);
  if (bytes.length > L.maxFileBytes) return fail('too-big');
  const s = parse(bytes, L);
  const { width: W, height: H, depth, layers, frames } = s;
  const bpp = depth / 8;

  if (layers.some((l) => l.kind === 'tilemap')) return fail('tilemap');
  for (const f of frames) for (const cel of f.cels.values()) if (cel.layer >= layers.length) return fail('bad-cel');

  // Layers as drawn. eye: the layer's own eye and every group's above it.
  // visible: drawn, which also leaves out reference layers and everything
  // inside a reference group (AUDIT -116, L4).
  const opacityValid = (s.flags & 1) !== 0;
  const groupsOnTheirOwn = (s.flags & 2) !== 0;
  const eye: boolean[] = [];
  const visible: boolean[] = [];
  const editable: boolean[] = [];
  layers.forEach((l, i) => {
    editable[i] = (l.flags & 2) !== 0 && (l.parent < 0 || editable[l.parent]);
    eye[i] = (l.flags & 1) !== 0 && (l.parent < 0 || eye[l.parent]);
    visible[i] = (l.flags & 1) !== 0 && (l.flags & 64) === 0 && (l.parent < 0 || visible[l.parent]);
  });
  const layerOpacity = (l: Layer) => (opacityValid ? l.opacity : 255);
  const childrenOf: number[][] = layers.map(() => []);
  const roots: number[] = [];
  layers.forEach((l, i) => (l.parent < 0 ? roots : childrenOf[l.parent]).push(i));

  // A cel's op. A linked cel draws its source's image at its own place and
  // opacity, as Aseprite's decoder does when they differ (L1).
  const resolve = makeResolver(frames);
  const celOp = (f: Parsed['frames'][number], fi: number, li: number, cel: Cel): CelOp | null => {
    const src = resolve(fi, cel);
    if (!src) return null;
    const dst = clipToCanvas(cel.x, cel.y, src.w, src.h, W, H);
    if (dst.w === 0) return null;
    return { kind: 'cel', src, dst, sx: dst.x - cel.x, sy: dst.y - cel.y, opacity: mulUn8(cel.opacity, layerOpacity(layers[li])), background: (layers[li].flags & 8) !== 0 };
  };
  // Aseprite's order: by layer index plus z-index, then by z-index. The
  // layer index counts groups (spec NOTE.2 and NOTE.5; AUDIT -116, M1).
  type Ranked = { rank: number; z: number; at: number; op: Op };
  const ranked = (items: Ranked[]): Op[] => items.sort((a, b) => a.rank - b.rank || a.z - b.z || a.at - b.at).map((x) => x.op);
  const planGroup = (f: Parsed['frames'][number], fi: number, members: number[], depth: number): Op[] => {
    const items: Ranked[] = [];
    members.forEach((i, at) => {
      if (!visible[i]) return;
      const l = layers[i];
      if (l.kind === 'group') {
        const ops = planGroup(f, fi, childrenOf[i], depth + 1);
        if (ops.length === 0) return;
        const rect = ops.reduce<Rect>((r, op) => union(r, op.kind === 'cel' ? op.dst : op.rect), { x: 0, y: 0, w: 0, h: 0 });
        items.push({ rank: at, z: 0, at, op: { kind: 'group', depth, rect, opacity: layerOpacity(l), ops } });
        return;
      }
      const cel = f.cels.get(i);
      const op = cel && celOp(f, fi, i, cel);
      if (op) items.push({ rank: at + (cel as Cel).z, z: (cel as Cel).z, at, op });
    });
    return ranked(items);
  };
  const plans: Op[][] = frames.map((f, fi) => {
    if (groupsOnTheirOwn) return planGroup(f, fi, roots, 0);
    const items: Ranked[] = [];
    layers.forEach((l, i) => {
      if (l.kind !== 'normal' || !visible[i]) return;
      const cel = f.cels.get(i);
      const op = cel && celOp(f, fi, i, cel);
      if (op) items.push({ rank: i + (cel as Cel).z, z: (cel as Cel).z, at: i, op });
    });
    return ranked(items);
  });

  // Count the work and the memory before inflating or drawing anything.
  const ids = new Map<object, number>();
  const id = (o: object) => { let v = ids.get(o); if (v === undefined) { v = ids.size; ids.set(o, v); } return v; };
  const keyOf = (op: CelOp, palette: Palette) => `${id(op.src)}:${depth === 8 ? id(palette) : 0}:${op.background ? 1 : 0}:${op.sx},${op.sy},${op.dst.w},${op.dst.h}`;
  let work = 0;
  let deepest = -1;
  const converted = new Map<string, number>();
  const count = (ops: Op[], palette: Palette) => {
    for (const op of ops) {
      if (op.kind === 'cel') {
        work += op.dst.w * op.dst.h;
        if (depth !== 32) converted.set(keyOf(op, palette), op.dst.w * op.dst.h * 4);
      } else {
        work += 2 * op.rect.w * op.rect.h;
        deepest = Math.max(deepest, op.depth);
        count(op.ops, palette);
      }
    }
  };
  plans.forEach((ops, fi) => count(ops, frames[fi].palette));
  let memory = frames.length * W * H * 4 + (deepest + 1) * W * H * 4;
  for (const n of converted.values()) memory += n;
  let toInflate = 0;
  for (const f of frames) {
    for (const cel of f.cels.values()) {
      if (cel.kind === 1) continue;
      memory += cel.w * cel.h * bpp;
      if (cel.kind === 2) toInflate++;
    }
  }
  // Layers L4: the cels kept as whole RGBA images. A raw RGBA cel is copied
  // out of the file; an indexed or grayscale one is converted once per
  // image and palette, and shared by its links (a link stays on its own
  // layer, so its background flag is its source's). Each copy counts as
  // memory and as work.
  const keepKey = (fi: number, src: Cel) => `${id(src)}:${depth === 8 ? id(frames[fi].palette) : 0}`;
  const kept = new Map<string, number>();
  if (opts.layers) {
    frames.forEach((f, fi) => {
      for (const cel of f.cels.values()) {
        const src = resolve(fi, cel);
        if (!src || (depth === 32 && src.kind !== 0)) continue;
        kept.set(keepKey(fi, src), src.w * src.h);
      }
    });
    for (const n of kept.values()) { memory += n * 4; work += n; }
  }
  const stats = opts.stats;
  if (stats) { stats.plannedWork = work; stats.inflateWork = toInflate * INFLATE_CEL_WORK; stats.drawnPixels = 0; stats.convertedPixels = 0; }
  if (memory > L.maxDecodedBytes) return fail('too-much-data');
  if (work + toInflate * INFLATE_CEL_WORK > L.maxWorkPixels) return fail('too-complex');
  const compressed = toInflate > 0;
  const inflate = opts.inflate === undefined ? (typeof DecompressionStream === 'function' ? inflateZlib : null) : opts.inflate;
  if (compressed && !inflate) return fail('no-inflate');

  for (const f of frames) {
    for (const cel of f.cels.values()) {
      if (cel.kind === 0) cel.image = cel.data;
      else if (cel.kind === 2) {
        const want = cel.w * cel.h * bpp;
        const out = await (inflate as ZlibInflate)(cel.data as Uint8Array, want);
        if (!out || out.length !== want) return fail('bad-cel');
        cel.image = out;
      }
    }
  }

  // Draw. One buffer per group depth, cleared only where the group draws.
  const buffers: Uint8ClampedArray[] = [];
  const cache = new Map<string, Uint8Array>();
  const run = (target: Uint8ClampedArray, ops: Op[], palette: Palette) => {
    for (const op of ops) {
      if (op.kind === 'cel') {
        if (stats) stats.drawnPixels += op.dst.w * op.dst.h;
        if (depth === 32) {
          drawRegion(target, W, op.src.image as Uint8Array, op.src.w, op.sx, op.sy, op.dst.w, op.dst.h, op.dst.x, op.dst.y, op.opacity);
        } else {
          const key = keyOf(op, palette);
          let img = cache.get(key);
          if (!img) {
            img = regionRgba(op.src, depth, palette, s.transparent, op.background, { x: op.sx, y: op.sy, w: op.dst.w, h: op.dst.h });
            cache.set(key, img);
            if (stats) stats.convertedPixels += op.dst.w * op.dst.h;
          }
          drawRegion(target, W, img, op.dst.w, 0, 0, op.dst.w, op.dst.h, op.dst.x, op.dst.y, op.opacity);
        }
        continue;
      }
      if (stats) stats.drawnPixels += 2 * op.rect.w * op.rect.h;
      const buf = (buffers[op.depth] ??= new Uint8ClampedArray(W * H * 4));
      for (let row = 0; row < op.rect.h; row++) {
        const at = ((op.rect.y + row) * W + op.rect.x) * 4;
        buf.fill(0, at, at + op.rect.w * 4);
      }
      run(buf, op.ops, palette);
      drawRegion(target, W, buf, W, op.rect.x, op.rect.y, op.rect.w, op.rect.h, op.rect.x, op.rect.y, op.opacity);
    }
  };
  const out: AseReadFrame[] = frames.map((f, fi) => {
    const pixels = new Uint8ClampedArray(W * H * 4);
    run(pixels, plans[fi], f.palette);
    for (let k = 3; k < pixels.length; k += 4) {
      if (pixels[k] === 0) { pixels[k - 3] = 0; pixels[k - 2] = 0; pixels[k - 1] = 0; }
    }
    return { durationMs: f.durationMs, pixels };
  });

  // Layers L4: every layer's cel, hidden and reference ones included.
  let cels: (AseReadCel | null)[][] | undefined;
  if (opts.layers) {
    const images = new Map<string, Uint8ClampedArray>();
    cels = frames.map((f, fi) => layers.map((l, li) => {
      const cel = f.cels.get(li);
      if (l.kind !== 'normal' || !cel) return null;
      const src = resolve(fi, cel);
      if (!src) return null;
      const key = keepKey(fi, src);
      let image = images.get(key);
      if (!image) {
        image = depth === 32 && src.kind === 0 ? Uint8ClampedArray.from(src.image as Uint8Array) : wholeRgba(src, depth, f.palette, s.transparent, (l.flags & 8) !== 0);
        images.set(key, image);
      }
      return { x: cel.x, y: cel.y, w: src.w, h: src.h, image, source: id(src), opacity: cel.opacity, z: cel.z };
    }));
  }

  // Tags, and the notes.
  const tags: AseReadTag[] = [];
  const badTags: string[] = [];
  for (const t of s.rawTags) {
    if (t.from > t.to || t.to >= frames.length) badTags.push(t.name);
    else tags.push({ name: t.name, from: t.from, to: t.to, direction: DIRECTIONS[t.dir] ?? 'forward', repeat: t.repeat, ...(t.color.some((v) => v !== 0) ? { color: t.color } : {}) });
  }
  const notes: AseNote[] = [];
  const named = (code: AseNoteCode, names: string[]) => { if (names.length) notes.push({ code, names }); };
  named('hidden-left-out', layers.filter((l) => (l.flags & 1) === 0).map((l) => l.name));
  named('reference-left-out', layers.filter((l) => (l.flags & 64) !== 0).map((l) => l.name));
  named('blend-as-normal', layers.filter((l, i) => visible[i] && l.blend !== 0 && (l.kind === 'normal' || groupsOnTheirOwn)).map((l) => l.name));
  named('tags-left-out', badTags);
  const palette = paletteColors(s.frames[0]?.palette, depth, s.transparent);

  return {
    ok: true,
    sprite: {
      width: W,
      height: H,
      colorDepth: depth,
      ...(s.slices > 0 ? { slices: s.slices } : {}),
      ...(s.pixelRatio[0] > 0 && s.pixelRatio[1] > 0 && s.pixelRatio[0] !== s.pixelRatio[1] ? { pixelRatio: s.pixelRatio } : {}),
      ...(s.userDataNotes.size ? { userDataNotes: NOTE_KINDS.filter((k) => s.userDataNotes.has(k)) } : {}),
      ...(opts.layers && s.paletteSize > 0 && s.frames[0] ? { paletteEntries: paletteEntries(s.frames[0].palette, s.paletteSize, s.paletteSet) } : {}),
      frames: out,
      tags,
      layers: layers.map((l, i) => ({
        name: l.name, kind: l.kind, visible: eye[i], drawn: visible[i],
        reference: (l.flags & 64) !== 0, background: (l.flags & 8) !== 0,
        // A group's blend and opacity count only when groups are drawn on
        // their own (Layers L4: the editor's notice names what is not drawn).
        blend: l.kind === 'group' && !groupsOnTheirOwn ? 0 : l.blend,
        opacity: l.kind === 'group' && !groupsOnTheirOwn ? 255 : layerOpacity(l),
        level: l.level, parent: l.parent, editable: editable[i],
        ...(l.userData !== undefined ? { userData: l.userData } : {}),
      })),
      notes,
      ...(palette.length > 0 ? { palette } : {}),
      ...(cels ? { cels } : {}),
    },
  };
}

/** Reads an Aseprite file. Never throws: a problem is an error code and its message. */
export async function readAseprite(bytes: Uint8Array, opts: AseReadOptions = {}): Promise<AseReadResult> {
  try {
    return await readInner(bytes, opts);
  } catch (e) {
    return fail(e instanceof AseError ? e.code : 'bad-chunk');
  }
}

