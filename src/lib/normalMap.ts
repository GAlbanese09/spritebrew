/**
 * Normal maps for Export (specs/normal-maps.md; DESIGN room 2026-12-29-014;
 * HQ 2026-12-29-053). A normal map is a second picture with the same layout
 * as the color sheet: each pixel's color says which way that pixel faces, so
 * a game engine can light a 2D sprite from any side.
 *
 * It is worked out from the sprite's shape, not drawn: the height of each
 * painted pixel is its distance to the nearest transparent pixel (or its
 * cell's edge), eased and capped, so edges slope away and the middle
 * rounds. The cap is half the depth of the sheet's deepest frame, from 4 to
 * 32 px, so a big figure lights as rounded and not only at its rim, and
 * every frame of a sheet has the same slope, so the light does not change
 * from frame to frame. A flat shield lights like a dome; the Export page
 * says so first.
 * Detail from shading (dark pixels read as creases) is off unless asked for.
 *
 * Encoding is green-up, the OpenGL convention, which is what both engines
 * read: Godot 4's canvas shader takes NORMAL_MAP as rgb * 2 - 1 with +y up
 * (servers/rendering/renderer_rd/shaders/canvas.glsl at b729a56c, line 704),
 * and Unity's 2D Lit shaders unpack _NormalMap the same way (Graphics at
 * 09e812d2, Normals2DCommon.hlsl, lines 23 and 30).
 *
 * Pure and synchronous. Every cell is made on its own and nothing is read
 * outside it, so frames never bleed into each other and the page can make
 * one cell per slice (normalCell) without freezing.
 */

export interface RgbaPicture {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A frame's place in the sheet, in pixels. */
export interface CellRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NormalMapOptions {
  /** 0 (Soft) to 1 (Strong); held to that range. */
  strength?: number;
  /** 0 (off) to 1: how much dark pixels sink, as creases. */
  detail?: number;
  /** How far in the edge's slope reaches, in pixels. normalMap works it out
   *  for the whole sheet (slopeFromDepth); a page making one cell per slice
   *  works it out once and passes it to each normalCell. */
  slopePx?: number;
}

/** Facing the viewer: what transparent pixels are written as. */
export const FLAT: readonly [number, number, number] = [128, 128, 255];
/** A pixel at or above this alpha is part of the sprite. */
export const PAINTED_ALPHA = 128;
/** How far in the edge's slope may reach, in pixels, before the top is flat. */
export const MIN_SLOPE_PX = 4;
export const MAX_SLOPE_PX = 32;
export const DEFAULT_STRENGTH = 0.5;
/** Strength 0 to 1 scales the slope by this range. */
const SLOPE_SOFT = 0.25;
const SLOPE_STRONG = 2;
/** At detail 1, the darkest pixel sinks by this share of DETAIL_PX. */
const DETAIL_DEPTH = 0.25;
/** Detail is measured against this depth, so a crease is as deep on any slope. */
const DETAIL_PX = 8;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** A unit normal as RGB, green-up: each axis -1..1 to 0..255. */
export function encodeNormal(x: number, y: number, z: number): [number, number, number] {
  const to = (v: number) => Math.min(255, Math.max(0, Math.round((v * 0.5 + 0.5) * 255)));
  return [to(x), to(y), to(z)];
}

/** RGB back to a unit-length normal. */
export function decodeNormal(r: number, g: number, b: number): [number, number, number] {
  const x = (r / 255) * 2 - 1, y = (g / 255) * 2 - 1, z = (b / 255) * 2 - 1;
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

/** One-dimensional squared distance transform (Felzenszwalb and Huttenlocher). */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/**
 * For a w by h mask (1 painted), each painted pixel's distance in pixels to
 * the nearest unpainted pixel, counting the ring just outside the cell as
 * unpainted; 0 for unpainted pixels.
 */
export function distanceToEdge(mask: Uint8Array, w: number, h: number): Float32Array {
  const W = w + 2, H = h + 2, BIG = 1e12;
  const grid = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inside = x > 0 && y > 0 && x <= w && y <= h && mask[(y - 1) * w + (x - 1)] === 1;
    grid[y * W + x] = inside ? BIG : 0;
  }
  const n = Math.max(W, H);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = grid[y * W + x];
    edt1d(f, H, d, v, z);
    for (let y = 0; y < H; y++) grid[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = grid[y * W + x];
    edt1d(f, W, d, v, z);
    for (let x = 0; x < W; x++) grid[y * W + x] = d[x];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(grid[(y + 1) * W + (x + 1)]);
  return out;
}

/** A quarter circle: the slope is steepest at the edge and flat at the top. */
const ease = (t: number) => Math.sqrt(1 - (1 - t) * (1 - t));

/** The rect cut to the picture, or null when nothing of it is inside. */
function cutRect(src: RgbaPicture, rect: CellRect): { x0: number; y0: number; w: number; h: number } | null {
  const x0 = Math.max(0, Math.floor(rect.x)), y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(src.width, Math.floor(rect.x + rect.w)), y1 = Math.min(src.height, Math.floor(rect.y + rect.h));
  return x1 > x0 && y1 > y0 ? { x0, y0, w: x1 - x0, h: y1 - y0 } : null;
}

function maskOf(src: RgbaPicture, r: { x0: number; y0: number; w: number; h: number }): Uint8Array {
  const mask = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    mask[y * r.w + x] = src.data[((r.y0 + y) * src.width + (r.x0 + x)) * 4 + 3] >= PAINTED_ALPHA ? 1 : 0;
  }
  return mask;
}

/** How deep the art in one cell is: its largest distance to an edge, in pixels. */
export function cellDepth(src: RgbaPicture, rect: CellRect): number {
  const r = cutRect(src, rect);
  if (!r) return 0;
  const dist = distanceToEdge(maskOf(src, r), r.w, r.h);
  let max = 0;
  for (let i = 0; i < dist.length; i++) if (dist[i] > max) max = dist[i];
  return max;
}

/** The slope for a sheet whose deepest frame is `depth` px deep: half of it, 4 to 32 px. */
export function slopeFromDepth(depth: number): number {
  if (!Number.isFinite(depth)) return MIN_SLOPE_PX;
  return Math.min(MAX_SLOPE_PX, Math.max(MIN_SLOPE_PX, Math.round(depth / 2)));
}

/**
 * Makes one cell's normal map, read only from `rect` in `src`, into the same
 * place in `out` (RGBA, the size of `src`). The rect is cut to the picture.
 */
export function normalCell(src: RgbaPicture, rect: CellRect, out: Uint8ClampedArray, options: NormalMapOptions = {}): void {
  const r = cutRect(src, rect);
  if (!r) return;
  const { x0, y0, w, h } = r;
  const strength = clamp01(options.strength ?? DEFAULT_STRENGTH);
  const detail = clamp01(options.detail ?? 0);
  const slope = SLOPE_SOFT + (SLOPE_STRONG - SLOPE_SOFT) * strength;
  const W = src.width, d = src.data;

  const mask = maskOf(src, r);
  const dist = distanceToEdge(mask, w, h);
  let reach = options.slopePx;
  if (reach === undefined || !Number.isFinite(reach) || reach <= 0) {
    let max = 0;
    for (let i = 0; i < dist.length; i++) if (dist[i] > max) max = dist[i];
    reach = slopeFromDepth(max);
  }
  const height = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    let hgt = reach * ease(Math.min(dist[i], reach) / reach);
    if (detail > 0) {
      const p = ((y0 + Math.floor(i / w)) * W + (x0 + (i % w))) * 4;
      const lum = (0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]) / 255;
      hgt += detail * DETAIL_DEPTH * DETAIL_PX * (lum - 1);
    }
    height[i] = hgt;
  }
  // Outside the cell and on transparent pixels the height is 0.
  const hAt = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : height[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = ((y0 + y) * W + (x0 + x)) * 4;
    let rgb: readonly [number, number, number] = FLAT;
    if (mask[y * w + x]) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) / 2;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) / 2;
      // Rows go down and green is up, so the y slope changes sign.
      const nx = -slope * dx, ny = slope * dy, len = Math.hypot(nx, ny, 1);
      rgb = encodeNormal(nx / len, ny / len, 1 / len);
    }
    out[o] = rgb[0];
    out[o + 1] = rgb[1];
    out[o + 2] = rgb[2];
    out[o + 3] = 255;
  }
}

/**
 * The normal map of a sheet: the same size, flat everywhere, then each cell
 * made on its own, all at one slope from the deepest cell. Pixels outside
 * every cell (padding) stay flat.
 */
export function normalMap(src: RgbaPicture, cells: readonly CellRect[], options: NormalMapOptions = {}): RgbaPicture {
  const out = new Uint8ClampedArray(src.width * src.height * 4);
  for (let i = 0; i < src.width * src.height; i++) {
    out[i * 4] = FLAT[0];
    out[i * 4 + 1] = FLAT[1];
    out[i * 4 + 2] = FLAT[2];
    out[i * 4 + 3] = 255;
  }
  let slopePx = options.slopePx;
  if (slopePx === undefined || !Number.isFinite(slopePx) || slopePx <= 0) {
    let depth = 0;
    for (const rect of cells) depth = Math.max(depth, cellDepth(src, rect));
    slopePx = slopeFromDepth(depth);
  }
  for (const rect of cells) normalCell(src, rect, out, { ...options, slopePx });
  return { width: src.width, height: src.height, data: out };
}
