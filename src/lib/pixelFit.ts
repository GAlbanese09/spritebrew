// Whole pixels in Auto-Prep (build/autoprep-whole-pixels-spec-d2.md; HQ
// 2026-12-03-107 and -111, DESIGN -109). Auto-Prep never rescales a figure by
// a fraction, which doubles some rows and columns of pixel art and drops
// others. It finds the figure's own pixel size, then draws it at the largest
// whole scale that fits Room to move's size plus one step (never below 1x for
// a figure that fits the frame), or shrinks a figure bigger than the frame by
// whole steps, keeping the top-left pixel of each block. Pure: pixels in,
// pixels out, so scripts/pixel-fit-test.mjs runs every case offline.

import { ADVANCED_ANIM_RESOLUTION_PRESETS } from './styleRegistry';

/** The frames the person can pick (Resolution, under More settings). */
const FRAMES: readonly number[] = ADVANCED_ANIM_RESOLUTION_PRESETS;

/** Where the figure stands in its frame ("Where it stands", headroom Part 2;
 *  build/headroom-part2-spec.md, HQ 2026-12-08-017): Centered, today's
 *  placement and the default, or On the ground. Either way the figure is
 *  only moved, by whole pixels: its size never depends on it. */
export type Anchor = 'center' | 'ground';

/** On the ground, the figure's lowest opaque row sits this many pixels above
 *  the frame's bottom edge: 4% of the frame, at least 2 (2, 3, 5 and 10 at
 *  32, 64, 128 and 256). */
export function groundGap(frame: number): number {
  return Math.max(2, Math.round(frame * 0.04));
}

/** How one figure was drawn into its frame. */
export interface PixelFit {
  /** Each of the figure's own pixels was native by native in the upload. */
  native: number;
  /** 'up': drawn at k times its own pixel size (k 1 or more). 'down': shrunk
   *  to 1/k, keeping the top-left pixel of each k by k block. */
  mode: 'up' | 'down';
  k: number;
  frame: number;
  /** Room to move when it was fitted. */
  pct: number;
  /** The figure as drawn. */
  width: number;
  height: number;
  /** Its long side over the frame, as a whole percent: the same measure as
   *  Room to move. */
  usedPct: number;
  /** The smallest bigger frame that helps: for a figure used larger than
   *  Room to move, one that reaches the setting with no shrink; for a shrink,
   *  one that keeps every pixel. Null when none does or none is needed. */
  betterFrame: number | null;
  /** Set when the figure is a copy with pixel edits made on a shrunk fit
   *  (AUDIT 2026-12-04-005 L1): the copy is 1/k of the upload's own size,
   *  and keepFrame is the smallest frame that holds the upload (null when
   *  none does). Every later fit of the copy carries it. */
  copy?: { k: number; keepFrame: number | null };
  /** Where it was asked to stand. */
  anchor?: Anchor;
  /** It stands on the ground: asked to, with something to draw. Its feet
   *  then end within the ground gap of the bottom edge. */
  grounded?: boolean;
  /** Set on an accepted character's fit when a move to this placement could
   *  not be made (its picture could not be decoded): the picture stands where
   *  it stood, and Room to move says so (DESIGN 2026-12-08-030 2). The next
   *  move made, or re-fit, clears it. */
  unmoved?: Anchor;
}

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** A pixel's colour, with every clear pixel the same, whatever colour sits
 *  under its zero alpha. */
function key(data: ArrayLike<number>, i: number): number {
  const a = data[i + 3];
  if (a === 0) return -1;
  return ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | a) >>> 0;
}

/**
 * The figure's own pixel size: the largest n that divides every run of equal
 * pixels along every row and every column, and the picture's width and height.
 * A picture already blown up 3x gives 3. Any single pixel of detail, a 1 px
 * outline or a smoothed edge gives 1, so a real 1x sprite is never reduced by
 * a flat area or a 2x2 pattern in it (HQ -111). One pass, stopping at 1.
 */
export function nativeScale(data: ArrayLike<number>, width: number, height: number): number {
  let n = gcd(width, height);
  for (let y = 0; y < height && n > 1; y++) {
    let run = 1;
    for (let x = 1; x < width; x++) {
      if (key(data, (y * width + x) * 4) === key(data, (y * width + x - 1) * 4)) run++;
      else { n = gcd(n, run); run = 1; if (n === 1) return 1; }
    }
    n = gcd(n, run);
  }
  for (let x = 0; x < width && n > 1; x++) {
    let run = 1;
    for (let y = 1; y < height; y++) {
      if (key(data, (y * width + x) * 4) === key(data, ((y - 1) * width + x) * 4)) run++;
      else { n = gcd(n, run); run = 1; if (n === 1) return 1; }
    }
    n = gcd(n, run);
  }
  return Math.max(1, n);
}

/** The scale for a figure w by h (at its own pixel size) in a frame at Room
 *  to move pct, before the better frame is known. */
function scaleFor(w: number, h: number, frame: number, pct: number) {
  const L = Math.max(w, h);
  const clamped = Math.max(1, Math.min(100, pct));
  const target = Math.max(1, Math.round(frame * (clamped / 100)));
  // One Room to move step, only ever upward (DESIGN -109 1), and never past
  // the frame itself.
  const room = Math.min(frame, target + Math.round(frame * 0.05));
  if (L <= frame) {
    const k = Math.max(1, Math.min(Math.floor(room / L), Math.floor(frame / L)));
    return { mode: 'up' as const, k, width: w * k, height: h * k };
  }
  let k = 2;
  while (Math.ceil(L / k) > room) k++;
  return { mode: 'down' as const, k, width: Math.ceil(w / k), height: Math.ceil(h / k) };
}

const used = (width: number, height: number, frame: number) => Math.round((100 * Math.max(width, height)) / frame);

/** The whole-pixel plan for a figure w by h at its own pixel size. */
export function pixelFitPlan(w: number, h: number, frame: number, pct: number, native = 1): PixelFit {
  const s = scaleFor(w, h, frame, pct);
  const usedPct = used(s.width, s.height, frame);
  let betterFrame: number | null = null;
  const L = Math.max(w, h);
  for (const F of FRAMES) {
    if (F <= frame) continue;
    if (s.mode === 'down') {
      if (L <= F) { betterFrame = F; break; }
    } else if (usedPct > pct) {
      const t = scaleFor(w, h, F, pct);
      if (t.mode === 'up' && used(t.width, t.height, F) <= pct) { betterFrame = F; break; }
    } else {
      break;
    }
  }
  return { native, mode: s.mode, k: s.k, frame, pct, width: s.width, height: s.height, usedPct, betterFrame };
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The box round every pixel that is not clear, or null for a clear
 *  picture. */
function opaqueBox(data: ArrayLike<number>, width: number, height: number): Box | null {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] !== 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** Where the top-left of a figure w by h goes in the frame. Centered: with
 *  Math.round both ways, as before. On the ground: centred across with
 *  floor, so an odd pixel always goes on the right, and down until its
 *  lowest row is at frame - 1 - gap, but never higher than `lowest`, the
 *  row it stands on centred (DESIGN 2026-12-08-030 1): the bottom gap is
 *  the smaller of the two, so a tall figure keeps Centered's row. Its feet
 *  then always end within the gap. */
function standAt(w: number, h: number, frame: number, anchor: Anchor, lowest: number): { x: number; y: number; grounded: boolean } {
  if (anchor === 'ground') {
    const feet = Math.max(lowest, frame - 1 - groundGap(frame));
    return { x: Math.floor((frame - w) / 2), y: feet - h + 1, grounded: true };
  }
  return { x: Math.round((frame - w) / 2), y: Math.round((frame - h) / 2), grounded: false };
}

/** Copies the part of a picture `width` wide into a clear frame with the
 *  part's top-left at (x, y). Anything that would fall outside the frame is
 *  left out. */
function paste(src: Uint8ClampedArray, width: number, part: Box, out: Uint8ClampedArray, frame: number, x: number, y: number): void {
  for (let row = part.y0; row <= part.y1; row++) {
    const ty = y + row - part.y0;
    if (ty < 0 || ty >= frame) continue;
    const a = Math.max(part.x0, part.x0 - x);
    const b = Math.min(part.x1, part.x0 - x + frame - 1);
    if (a > b) continue;
    out.set(src.subarray((row * width + a) * 4, (row * width + b + 1) * 4), (ty * frame + x + a - part.x0) * 4);
  }
}

/** Draws src into a clear frame by the whole-pixel plan: trimmed to the
 *  figure, reduced to its own pixel size, scaled by k or shrunk to 1/k,
 *  then placed. Centered (the default) is today's placement, byte for byte:
 *  the drawn box centred. On the ground places the figure's opaque pixels as
 *  drawn (a shrink can drop a row or column on any side), never higher than
 *  Centered puts them. */
export function fitPixels(src: Pixels, frame: number, pct: number, anchor: Anchor = 'center'): { data: Uint8ClampedArray<ArrayBuffer>; fit: PixelFit } {
  const out = new Uint8ClampedArray(frame * frame * 4);
  // The figure's box: every pixel that is not clear.
  const found = opaqueBox(src.data, src.width, src.height);
  if (!found) {
    // Nothing to draw: a clear frame, at 1x.
    return { data: out, fit: { native: 1, mode: 'up', k: 1, frame, pct, width: 0, height: 0, usedPct: 0, betterFrame: null, anchor, grounded: false } };
  }
  const { x0, y0, x1, y1 } = found;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const box = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    const from = ((y0 + y) * src.width + x0) * 4;
    box.set(src.data.subarray(from, from + bw * 4), y * bw * 4);
  }
  const n = nativeScale(box, bw, bh);
  const w = bw / n, h = bh / n;
  const fit = pixelFitPlan(w, h, frame, pct, n);
  // The figure as drawn, before it is placed.
  const fig = new Uint8ClampedArray(fit.width * fit.height * 4);
  for (let y = 0; y < fit.height; y++) {
    for (let x = 0; x < fit.width; x++) {
      // The figure's own pixel this pixel shows, then its top-left pixel in
      // the box.
      const ax = fit.mode === 'up' ? Math.floor(x / fit.k) : x * fit.k;
      const ay = fit.mode === 'up' ? Math.floor(y / fit.k) : y * fit.k;
      const from = ((ay * n) * bw + ax * n) * 4;
      const to = (y * fit.width + x) * 4;
      fig[to] = box[from];
      fig[to + 1] = box[from + 1];
      fig[to + 2] = box[from + 2];
      fig[to + 3] = box[from + 3];
    }
  }
  let part: Box = { x0: 0, y0: 0, x1: fit.width - 1, y1: fit.height - 1 };
  const centred = standAt(fit.width, fit.height, frame, 'center', 0);
  let at = centred;
  if (anchor === 'ground') {
    const drawn = opaqueBox(fig, fit.width, fit.height);
    if (drawn) {
      part = drawn;
      at = standAt(drawn.x1 - drawn.x0 + 1, drawn.y1 - drawn.y0 + 1, frame, 'ground', centred.y + drawn.y1);
    }
  }
  paste(fig, fit.width, part, out, frame, at.x, at.y);
  return { data: out, fit: { ...fit, anchor, grounded: at.grounded } };
}

/** Moves a drawn figure to where it stands, for a character with pixel
 *  edits, which has no base to fit again: every pixel keeps its colour and
 *  they all move together by whole pixels, so the edits move with the
 *  figure. Its opaque pixels count, as drawn. Centred with Math.round, as a
 *  fit centres a figure it scales; on the ground as fitPixels stands one,
 *  never higher than the picture's own lowest row (the move to the ground
 *  starts from the picture as it stood centred). */
export function placeFigure(px: Pixels, frame: number, anchor: Anchor): { data: Uint8ClampedArray<ArrayBuffer>; grounded: boolean } {
  const out = new Uint8ClampedArray(frame * frame * 4);
  const b = opaqueBox(px.data, px.width, px.height);
  if (!b) return { data: out, grounded: false };
  const at = standAt(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1, frame, anchor, b.y1);
  paste(px.data, px.width, b, out, frame, at.x, at.y);
  return { data: out, grounded: at.grounded };
}

/** The mark an edit made on this fit carries: the fit's own shrink, or the
 *  copy's mark it already had (times a further shrink of that copy).
 *  Nothing for an edit on a whole fit, which drops no pixel. */
export function copyMark(fit: PixelFit | undefined): PixelFit['copy'] {
  if (!fit) return undefined;
  if (fit.copy) return { k: fit.copy.k * (fit.mode === 'down' ? fit.k : 1), keepFrame: fit.copy.keepFrame };
  if (fit.mode === 'down') return { k: fit.k, keepFrame: fit.betterFrame };
  return undefined;
}

/** A fit of an edited copy, with the copy's mark on it. */
export function withCopy(fit: PixelFit, mark: PixelFit['copy']): PixelFit {
  return mark ? { ...fit, copy: mark } : fit;
}

/** "a half-size copy", "a third-size copy", "a quarter-size copy", then
 *  "a copy at 1/5 size" (DESIGN 2026-12-04-020). */
export function copyWords(k: number): string {
  const named: Record<number, string> = { 2: 'half', 3: 'third', 4: 'quarter' };
  return named[k] ? `a ${named[k]}-size copy` : `a copy at 1/${k} size`;
}

/** "by half", "to a third" and so on, for a shrink to 1/k. */
export function shrinkWords(k: number): string {
  const named: Record<number, string> = { 2: 'by half', 3: 'to a third', 4: 'to a quarter', 5: 'to a fifth', 6: 'to a sixth', 7: 'to a seventh', 8: 'to an eighth' };
  return named[k] ?? `to 1/${k}`;
}
