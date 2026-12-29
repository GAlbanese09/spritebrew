/**
 * Writes Aseprite files (.aseprite) in the browser (W2, competitive push;
 * HQ 2026-11-03-007 and -021). No maintained, licence-clean JS writer
 * exists (research/editor-export-build-refs.md Q2), so this follows
 * Aseprite's own spec (aseprite/aseprite docs/ase-file-specs.md):
 *
 * - RGBA (32 bpp), header flag 1 (layer opacity valid), one layer.
 * - Frame 0 carries a Color Profile chunk (sRGB), a Palette chunk (the
 *   distinct colours found, at most 256), the Layer chunk and the Tags
 *   chunk, with one User Data chunk per tag for its colour.
 * - Every frame has its own duration and one cel: a zlib-compressed image
 *   trimmed to the frame's opaque bounds (type 2), or a link to an earlier
 *   frame with identical pixels (type 1). A fully transparent frame has no
 *   cel. Frames are never dropped, so tag ranges stay right.
 *
 * Indexed (the project palette, slice P2; spec specs/project-palette.md
 * section 4): with `indexed`, the file is 8 bits a pixel, its palette is a
 * see-through slot at index 0 (the transparent index) and then the project
 * palette in its own order, unused colors kept, as the indexed PNG has it;
 * each cel holds palette indexes. A pixel outside the palette, or half see-
 * through, is refused rather than written (the export snaps first when the
 * person asks).
 *
 * Layers (L4; HQ 2026-12-23-061; specs/layers-l3-l4-words.md 2.2):
 * encodeAsepriteLayers writes every layer, bottom to top, with its name,
 * visibility, lock (Aseprite's "editable" flag) and reference flag, and a
 * User Data chunk with its text when it has one (SpriteBrew's marks). Each
 * layer's cels are planned on their own, so a cel links only to an earlier
 * frame of the same layer. A placed layer (an equipment layer) is one
 * drawing shown on every frame at that frame's offset: its image is written
 * once, whole, on the first frame, and every later frame links to it at its
 * own place, so nothing that moved off the canvas is lost. Aseprite keeps a
 * link at a new place as a copy there. encodeAseprite is the one-layer case
 * and writes the same bytes as before.
 *
 * zlib comes from the browser's CompressionStream('deflate'), which writes
 * exactly the zlib format a cel needs; where it is missing, a stored
 * (uncompressed) zlib stream is written instead, which every inflater
 * reads. No dependency.
 *
 * Pure apart from the compressor, which callers may pass in; tested
 * offline by scripts/aseprite-writer-test.mjs with its own reader.
 */

import { INDEXED_TOO_MANY, indexedOrder, paletteIndexes } from './indexedPng';

/** One frame: W x H RGBA bytes and its duration in ms. */
export interface AseFrame {
  pixels: Uint8ClampedArray | Uint8Array;
  durationMs: number;
}

export type AseTagDirection = 'forward' | 'reverse' | 'pingpong' | 'pingpong_reverse';

/** A tag: an animation's frame range (inclusive), as Aseprite names it. */
export interface AseTag {
  name: string;
  from: number;
  to: number;
  direction?: AseTagDirection;
  /** 0 plays forever (Aseprite's default); 1 plays once. */
  repeat?: number;
  /** Tag colour as [r, g, b]. */
  color?: readonly [number, number, number];
}

export interface AseDocument {
  width: number;
  height: number;
  frames: AseFrame[];
  tags: AseTag[];
  layerName?: string;
  /** The project palette ('#rrggbb', at most 255): write the file indexed
   *  against it. Absent: RGBA, as before. */
  indexed?: readonly string[];
}

/** One layer for encodeAsepriteLayers: either a cel per frame, or one
 *  placed drawing. */
export interface AseWriteLayer {
  name: string;
  /** Default true. */
  visible?: boolean;
  /** Aseprite's "editable" flag; false is locked. Default true. */
  editable?: boolean;
  /** Aseprite's reference flag. Default false. */
  reference?: boolean;
  /** Text for a User Data chunk right after the layer (SpriteBrew's marks). */
  userData?: string;
  /** Per frame: W x H RGBA, or null for no cel. */
  cels?: readonly (Uint8ClampedArray | Uint8Array | null)[];
  /** Or one drawing (W x H RGBA, in its own place) shown on every frame at
   *  that frame's offset, in whole pixels. */
  placed?: { drawing: Uint8ClampedArray | Uint8Array; offsets: readonly { x: number; y: number }[] };
}

/** A sprite with layers: a duration per frame, layers bottom to top. */
export interface AseLayeredDocument {
  width: number;
  height: number;
  durations: readonly number[];
  layers: readonly AseWriteLayer[];
  tags: AseTag[];
  /** As AseDocument.indexed. */
  indexed?: readonly string[];
  /** For an RGBA file: the palette to write, entry by entry (r, g, b, a; at
   *  most 256), in place of the colors collected from the cels: an opened
   *  file's own, written back as read (Layers L4; HQ 2026-12-24-009; AUDIT
   *  p2 L2). */
  palette?: readonly (readonly [number, number, number, number])[];
}

/** Compresses bytes to a zlib stream. */
export type ZlibCompress = (raw: Uint8Array) => Promise<Uint8Array>;

const TAG_DIRECTION: Record<AseTagDirection, number> = { forward: 0, reverse: 1, pingpong: 2, pingpong_reverse: 3 };
const MAX_PALETTE = 256;

export const ASE_MAGIC = 0xa5e0;
export const ASE_FRAME_MAGIC = 0xf1fa;
export const CHUNK_LAYER = 0x2004;
export const CHUNK_CEL = 0x2005;
export const CHUNK_COLOR_PROFILE = 0x2007;
export const CHUNK_TAGS = 0x2018;
export const CHUNK_PALETTE = 0x2019;
export const CHUNK_USER_DATA = 0x2020;

/** A frame's duration as playback shows it: 1000 / fps, rounded, at least 1 ms
 *  (HQ 2026-11-03-021, ruling 1: the stored per-frame duration is not yet
 *  real; the timeline will make it so). */
export function frameDurationFromFps(fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) return 100;
  return clampWord(Math.round(1000 / fps), 1);
}

function clampWord(v: number, min = 0): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(0xffff, Math.round(v)));
}

/** Adler-32 of `data` (zlib's trailer). */
export function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  const MOD = 65521;
  // 5552 is the largest block that cannot overflow 32 bits before the mod.
  for (let i = 0; i < data.length; ) {
    const end = Math.min(i + 5552, data.length);
    for (; i < end; i++) {
      a += data[i];
      b += a;
    }
    a %= MOD;
    b %= MOD;
  }
  return ((b << 16) | a) >>> 0;
}

/** A zlib stream of stored (uncompressed) deflate blocks: the fallback when
 *  CompressionStream is missing. */
export function zlibStored(raw: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(raw.length / 0xffff));
  const out = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  let o = 0;
  out[o++] = 0x78; // CMF: deflate, 32K window
  out[o++] = 0x01; // FLG: no dictionary, fastest; (0x78 << 8 | 0x01) % 31 === 0
  for (let b = 0; b < blocks; b++) {
    const start = b * 0xffff;
    const len = Math.min(0xffff, raw.length - start);
    out[o++] = b === blocks - 1 ? 1 : 0; // BFINAL, BTYPE 00 (stored)
    out[o++] = len & 0xff;
    out[o++] = len >>> 8;
    out[o++] = ~len & 0xff;
    out[o++] = (~len >>> 8) & 0xff;
    out.set(raw.subarray(start, start + len), o);
    o += len;
  }
  const ad = adler32(raw);
  out[o++] = ad >>> 24;
  out[o++] = (ad >>> 16) & 0xff;
  out[o++] = (ad >>> 8) & 0xff;
  out[o++] = ad & 0xff;
  return out;
}

/** zlib through the browser's CompressionStream, else stored blocks. */
export const zlibCompress: ZlibCompress = async (raw) => {
  if (typeof CompressionStream === 'function') {
    try {
      const stream = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      // Fall through to stored blocks.
    }
  }
  return zlibStored(raw);
};

/** A growable little-endian byte writer. */
class ByteWriter {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  length = 0;

  private ensure(n: number): void {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  byte(v: number): void { this.ensure(1); this.view.setUint8(this.length, v & 0xff); this.length += 1; }
  word(v: number): void { this.ensure(2); this.view.setUint16(this.length, v & 0xffff, true); this.length += 2; }
  short(v: number): void { this.ensure(2); this.view.setInt16(this.length, v, true); this.length += 2; }
  dword(v: number): void { this.ensure(4); this.view.setUint32(this.length, v >>> 0, true); this.length += 4; }
  zeros(n: number): void { this.ensure(n); this.buf.fill(0, this.length, this.length + n); this.length += n; }
  bytes(b: Uint8Array): void { this.ensure(b.length); this.buf.set(b, this.length); this.length += b.length; }
  string(s: string): void {
    const b = new TextEncoder().encode(s);
    let n = Math.min(b.length, 0xffff);
    // Cut a long string on a character boundary: never inside a UTF-8 sequence.
    if (n < b.length) while (n > 0 && (b[n] & 0xc0) === 0x80) n--;
    this.word(n);
    this.bytes(b.subarray(0, n));
  }
  /** Writes a DWORD at an earlier offset (sizes known only at the end). */
  patchDword(at: number, v: number): void { this.view.setUint32(at, v >>> 0, true); }
  patchWord(at: number, v: number): void { this.view.setUint16(at, v & 0xffff, true); }
  result(): Uint8Array { return this.buf.slice(0, this.length); }
}

/** Opaque bounds of a W x H RGBA image, or null when fully transparent. */
export function opaqueBounds(px: Uint8ClampedArray | Uint8Array, W: number, H: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (px[(y * W + x) * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function crop(px: Uint8ClampedArray | Uint8Array, W: number, r: { x: number; y: number; w: number; h: number }): Uint8Array {
  const out = new Uint8Array(r.w * r.h * 4);
  for (let row = 0; row < r.h; row++) {
    const s = ((r.y + row) * W + r.x) * 4;
    out.set(px.subarray(s, s + r.w * 4), row * r.w * 4);
  }
  return out;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The distinct visible colours (RGBA), in the order first seen, at most 256. */
export function collectPalette(frames: readonly AseFrame[]): [number, number, number, number][] {
  const seen = new Set<number>();
  const out: [number, number, number, number][] = [];
  for (const f of frames) {
    const px = f.pixels;
    for (let i = 0; i + 3 < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      const key = ((px[i] << 24) | (px[i + 1] << 16) | (px[i + 2] << 8) | px[i + 3]) >>> 0;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([px[i], px[i + 1], px[i + 2], px[i + 3]]);
      if (out.length === MAX_PALETTE) return out;
    }
  }
  return out;
}

export type CelPlan =
  | { kind: 'none' }
  | { kind: 'image'; x: number; y: number; w: number; h: number; raw: Uint8Array }
  // A link carries its twin's position: Aseprite treats a linked cel whose
  // x, y or opacity differ from the cel it links to as a copy placed at the
  // link's own x, y (aseprite_decoder.cpp, readCelChunk).
  | { kind: 'link'; frame: number; x: number; y: number };

/**
 * Plans each frame's cel: trimmed to its opaque bounds, or a link to the
 * first earlier frame with identical pixels (a link always points at a real
 * image cel), or none for a fully transparent frame. Candidates are bucketed
 * by bounds and checksum, so bytes are compared only between likely twins;
 * `compares` counts those byte comparisons (a long sheet of near-identical
 * frames needs none), so a test can pin the work without timing it.
 */
export function planCels(frames: readonly AseFrame[], W: number, H: number): { plans: CelPlan[]; compares: number } {
  return planCelList(frames.map((f) => f.pixels), W, H);
}

/** planCels over one layer's cels, where null is no cel (Layers L4). */
function planCelList(list: readonly (Uint8ClampedArray | Uint8Array | null)[], W: number, H: number): { plans: CelPlan[]; compares: number } {
  const plans: CelPlan[] = [];
  const buckets = new Map<string, number[]>();
  let compares = 0;
  for (const [fi, px] of list.entries()) {
    const r = px ? opaqueBounds(px, W, H) : null;
    if (!px || !r) { plans.push({ kind: 'none' }); continue; }
    const raw = crop(px, W, r);
    const key = `${r.x},${r.y},${r.w},${r.h},${adler32(raw)}`;
    const same = buckets.get(key) ?? [];
    const twin = same.find((i) => {
      const p = plans[i];
      if (p.kind !== 'image') return false;
      compares++;
      return sameBytes(p.raw, raw);
    });
    if (twin !== undefined) {
      plans.push({ kind: 'link', frame: twin, x: r.x, y: r.y });
    } else {
      plans.push({ kind: 'image', ...r, raw });
      same.push(fi);
      buckets.set(key, same);
    }
  }
  return { plans, compares };
}

/** Encodes a document as .aseprite bytes. Throws on a size Aseprite cannot
 *  hold or on pixel data of the wrong length. One layer: the same bytes as
 *  encodeAsepriteLayers with that one layer. */
export async function encodeAseprite(doc: AseDocument, compress: ZlibCompress = zlibCompress): Promise<Uint8Array> {
  const { width: W, height: H, frames } = doc;
  checkSize(W, H, frames.length);
  for (const [i, f] of frames.entries()) {
    if (f.pixels.length !== W * H * 4) throw new Error(`asepriteWriter: frame ${i} has ${f.pixels.length} bytes, expected ${W * H * 4}`);
  }
  return encodeAsepriteLayers({
    width: W,
    height: H,
    durations: frames.map((f) => f.durationMs),
    layers: [{ name: doc.layerName || 'Layer 1', cels: frames.map((f) => f.pixels) }],
    tags: doc.tags,
    indexed: doc.indexed,
  }, compress);
}

function checkSize(W: number, H: number, frames: number): void {
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < 1 || H < 1 || W > 0xffff || H > 0xffff) {
    throw new Error(`asepriteWriter: bad size ${W}x${H}`);
  }
  if (frames < 1 || frames > 0xffff) throw new Error(`asepriteWriter: bad frame count ${frames}`);
}

/** A cel's place must fit a signed 16-bit field. */
const isShort = (v: number) => Number.isInteger(v) && v >= -0x8000 && v <= 0x7fff;

/** A placed layer's plans: the drawing's opaque part, whole, on the first
 *  frame at that frame's offset, and a link to it on every later frame at
 *  its own offset; none anywhere when the drawing is clear. */
function planPlaced(placed: NonNullable<AseWriteLayer['placed']>, frames: number, W: number, H: number): CelPlan[] {
  const r = opaqueBounds(placed.drawing, W, H);
  if (!r) return Array.from({ length: frames }, () => ({ kind: 'none' }) as CelPlan);
  const raw = crop(placed.drawing, W, r);
  return placed.offsets.map((o, fi): CelPlan => {
    const x = r.x + o.x, y = r.y + o.y;
    if (!isShort(x) || !isShort(y)) throw new Error(`asepriteWriter: offset ${o.x},${o.y} on frame ${fi} is out of range`);
    return fi === 0 ? { kind: 'image', x, y, w: r.w, h: r.h, raw } : { kind: 'link', frame: 0, x, y };
  });
}

/** Encodes a sprite with layers as .aseprite bytes (Layers L4). Throws on a
 *  size Aseprite cannot hold, a layer with neither or both of cels and
 *  placed, pixel data of the wrong length, or an offset out of range. */
export async function encodeAsepriteLayers(doc: AseLayeredDocument, compress: ZlibCompress = zlibCompress): Promise<Uint8Array> {
  const { width: W, height: H, durations, layers } = doc;
  const frameCount = durations.length;
  checkSize(W, H, frameCount);
  if (layers.length < 1 || layers.length > 0xffff) throw new Error(`asepriteWriter: bad layer count ${layers.length}`);
  for (const [li, l] of layers.entries()) {
    if (!l.cels === !l.placed) throw new Error(`asepriteWriter: layer ${li} needs either cels or placed`);
    if (l.cels) {
      if (l.cels.length !== frameCount) throw new Error(`asepriteWriter: layer ${li} has ${l.cels.length} cels for ${frameCount} frames`);
      for (const [fi, px] of l.cels.entries()) {
        if (px && px.length !== W * H * 4) throw new Error(`asepriteWriter: layer ${li} frame ${fi} has ${px.length} bytes, expected ${W * H * 4}`);
      }
    } else if (l.placed) {
      if (l.placed.drawing.length !== W * H * 4) throw new Error(`asepriteWriter: layer ${li} drawing has ${l.placed.drawing.length} bytes, expected ${W * H * 4}`);
      if (l.placed.offsets.length !== frameCount) throw new Error(`asepriteWriter: layer ${li} has ${l.placed.offsets.length} offsets for ${frameCount} frames`);
    }
  }

  // plans[layer][frame]
  const plans: CelPlan[][] = layers.map((l) => (l.placed ? planPlaced(l.placed, frameCount, W, H) : planCelList(l.cels ?? [], W, H).plans));
  // Indexed: each cel's pixels as palette indexes, refused when one cannot
  // be (paletteIndexes throws), so nothing is written silently.
  const indexed = doc.indexed ? indexedOrder(doc.indexed) : null;
  if (doc.indexed && !indexed) throw new Error(INDEXED_TOO_MANY);
  const zipped = await Promise.all(plans.map((row) => Promise.all(row.map((p) => {
    if (p.kind !== 'image') return Promise.resolve(null);
    return compress(indexed ? paletteIndexes(p.raw, indexed.colors).indexes : p.raw);
  }))));

  // The palette's colors in the order first seen: frame by frame, layer by
  // layer (a placed layer's drawing counts once, on the first frame).
  const seenIn: AseFrame[] = [];
  for (let fi = 0; fi < frameCount; fi++) {
    for (const l of layers) {
      const px = l.placed ? (fi === 0 ? l.placed.drawing : null) : l.cels?.[fi];
      if (px) seenIn.push({ pixels: px, durationMs: 0 });
    }
  }
  const palette: [number, number, number, number][] = indexed
    ? [[0, 0, 0, 0], ...indexed.colors.map((c): [number, number, number, number] => {
        const k = parseInt(c.slice(1), 16);
        return [(k >> 16) & 255, (k >> 8) & 255, k & 255, 255];
      })]
    : doc.palette && doc.palette.length > 0
      ? doc.palette.slice(0, MAX_PALETTE).map(([r, g, b, a]): [number, number, number, number] => [r & 255, g & 255, b & 255, a & 255])
      : collectPalette(seenIn);
  if (palette.length === 0) palette.push([0, 0, 0, 255]);
  const tags = doc.tags.filter((t) => t.from >= 0 && t.to >= t.from && t.to < frameCount);

  const w = new ByteWriter();
  // Header, 128 bytes.
  w.dword(0); // file size, patched at the end
  w.word(ASE_MAGIC);
  w.word(frameCount);
  w.word(W);
  w.word(H);
  w.word(indexed ? 8 : 32); // indexed, or RGBA
  w.dword(1); // flags: layer opacity valid
  w.word(clampWord(durations[0], 1)); // speed (deprecated): the first frame's
  w.dword(0);
  w.dword(0);
  w.byte(0); // transparent index (indexed sprites only): the see-through slot
  w.zeros(3);
  w.word(palette.length === MAX_PALETTE ? 0 : palette.length); // number of colours (0 means 256)
  w.byte(1); // pixel width
  w.byte(1); // pixel height
  w.short(0); // grid x
  w.short(0); // grid y
  w.word(16); // grid width
  w.word(16); // grid height
  w.zeros(84);

  for (let fi = 0; fi < frameCount; fi++) {
    const frameStart = w.length;
    w.dword(0); // bytes in this frame, patched
    w.word(ASE_FRAME_MAGIC);
    const oldCountAt = w.length;
    w.word(0); // old chunk count, patched
    w.word(clampWord(durations[fi], 1));
    w.zeros(2);
    const newCountAt = w.length;
    w.dword(0); // chunk count, patched
    let chunks = 0;
    const chunk = (type: number, body: (cw: ByteWriter) => void) => {
      const start = w.length;
      w.dword(0);
      w.word(type);
      body(w);
      w.patchDword(start, w.length - start);
      chunks++;
    };

    if (fi === 0) {
      chunk(CHUNK_COLOR_PROFILE, (c) => {
        c.word(1); // sRGB
        c.word(0); // flags
        c.dword(0); // fixed gamma (unused without flag 1)
        c.zeros(8);
      });
      chunk(CHUNK_PALETTE, (c) => {
        c.dword(palette.length);
        c.dword(0);
        c.dword(palette.length - 1);
        c.zeros(8);
        for (const [r, g, b, a] of palette) {
          c.word(0); // no name
          c.byte(r); c.byte(g); c.byte(b); c.byte(a);
        }
      });
      for (const l of layers) {
        chunk(CHUNK_LAYER, (c) => {
          // 1 visible, 2 editable, 64 reference.
          c.word((l.visible === false ? 0 : 1) | (l.editable === false ? 0 : 2) | (l.reference ? 64 : 0));
          c.word(0); // normal layer
          c.word(0); // child level
          c.word(0); // default width (ignored)
          c.word(0); // default height (ignored)
          c.word(0); // blend: normal
          c.byte(255); // opacity
          c.zeros(3);
          c.string(l.name || 'Layer 1');
        });
        // The layer's text, in the User Data chunk that follows it.
        if (l.userData !== undefined) {
          chunk(CHUNK_USER_DATA, (c) => {
            c.dword(1); // has text
            c.string(l.userData as string);
          });
        }
      }
      if (tags.length > 0) {
        chunk(CHUNK_TAGS, (c) => {
          c.word(tags.length);
          c.zeros(8);
          for (const t of tags) {
            const [r, g, b] = t.color ?? [0, 0, 0];
            c.word(t.from);
            c.word(t.to);
            c.byte(TAG_DIRECTION[t.direction ?? 'forward']);
            c.word(clampWord(t.repeat ?? 0));
            c.zeros(6);
            c.byte(r); c.byte(g); c.byte(b); // deprecated colour, kept for 1.2 readers
            c.byte(0);
            c.string(t.name);
          }
        });
        // One User Data chunk per tag, in order: the tag's colour (1.3).
        for (const t of tags) {
          chunk(CHUNK_USER_DATA, (c) => {
            if (t.color) {
              c.dword(2); // has colour
              c.byte(t.color[0]); c.byte(t.color[1]); c.byte(t.color[2]); c.byte(255);
            } else {
              c.dword(0);
            }
          });
        }
      }
    }

    for (let li = 0; li < layers.length; li++) {
      const plan = plans[li][fi];
      if (plan.kind === 'none') continue;
      chunk(CHUNK_CEL, (c) => {
        c.word(li); // layer index
        c.short(plan.x);
        c.short(plan.y);
        c.byte(255); // opacity
        c.word(plan.kind === 'image' ? 2 : 1); // compressed image, or linked
        c.short(0); // z-index
        c.zeros(5);
        if (plan.kind === 'image') {
          c.word(plan.w);
          c.word(plan.h);
          c.bytes(zipped[li][fi]!);
        } else {
          c.word(plan.frame);
        }
      });
    }

    w.patchWord(oldCountAt, Math.min(chunks, 0xffff));
    w.patchDword(newCountAt, chunks);
    w.patchDword(frameStart, w.length - frameStart);
  }

  w.patchDword(0, w.length);
  return w.result();
}

/** One animation as the export knows it: its frames in order (each W x H
 *  RGBA), its fps and loop flag, its tag name and colour, and, when its
 *  frames have their own timing (ED-12), each frame's duration in ms. */
export interface AseAnimationInput {
  name: string;
  fps: number;
  loop: boolean;
  color?: readonly [number, number, number];
  frames: (Uint8ClampedArray | Uint8Array)[];
  durations?: readonly number[];
}

/**
 * The document for a sheet's animations: frames in animation order, each
 * with the duration playback uses (its own when the animation lists one,
 * else frameDurationFromFps), and one tag per animation that has frames
 * (forward; plays once when the animation does not loop). An animation with
 * no frames gets no tag and shifts nothing.
 */
export function asepriteDocumentFrom(animations: readonly AseAnimationInput[], W: number, H: number, layerName = 'Layer 1'): AseDocument {
  const frames: AseFrame[] = [];
  const tags: AseTag[] = [];
  for (const a of animations) {
    if (a.frames.length === 0) continue;
    const from = frames.length;
    const byFps = frameDurationFromFps(a.fps);
    a.frames.forEach((pixels, i) => frames.push({ pixels, durationMs: a.durations?.[i] ?? byFps }));
    tags.push({ name: a.name, from, to: frames.length - 1, direction: 'forward', repeat: a.loop ? 0 : 1, color: a.color });
  }
  return { width: W, height: H, frames, tags, layerName };
}
