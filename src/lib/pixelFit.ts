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

/** Draws src into a clear frame by the whole-pixel plan: trimmed to the
 *  figure, reduced to its own pixel size, scaled by k or shrunk to 1/k,
 *  and centred as before. */
export function fitPixels(src: Pixels, frame: number, pct: number): { data: Uint8ClampedArray<ArrayBuffer>; fit: PixelFit } {
  const out = new Uint8ClampedArray(frame * frame * 4);
  // The figure's box: every pixel that is not clear.
  let x0 = src.width, y0 = src.height, x1 = -1, y1 = -1;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (src.data[(y * src.width + x) * 4 + 3] !== 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) {
    // Nothing to draw: a clear frame, at 1x.
    return { data: out, fit: { native: 1, mode: 'up', k: 1, frame, pct, width: 0, height: 0, usedPct: 0, betterFrame: null } };
  }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const box = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    const from = ((y0 + y) * src.width + x0) * 4;
    box.set(src.data.subarray(from, from + bw * 4), y * bw * 4);
  }
  const n = nativeScale(box, bw, bh);
  const w = bw / n, h = bh / n;
  const fit = pixelFitPlan(w, h, frame, pct, n);
  const ox = Math.round((frame - fit.width) / 2);
  const oy = Math.round((frame - fit.height) / 2);
  for (let y = 0; y < fit.height; y++) {
    for (let x = 0; x < fit.width; x++) {
      // The figure's own pixel this frame pixel shows, then its top-left
      // pixel in the box.
      const ax = fit.mode === 'up' ? Math.floor(x / fit.k) : x * fit.k;
      const ay = fit.mode === 'up' ? Math.floor(y / fit.k) : y * fit.k;
      const from = ((ay * n) * bw + ax * n) * 4;
      const to = ((oy + y) * frame + ox + x) * 4;
      out[to] = box[from];
      out[to + 1] = box[from + 1];
      out[to + 2] = box[from + 2];
      out[to + 3] = box[from + 3];
    }
  }
  return { data: out, fit };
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
