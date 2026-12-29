/**
 * The frame size of an Animate sheet that records none, read from its pixels
 * (HQ 2026-12-29-077, a live fault). The Gallery's entries carry no frame
 * size; the guess they used tried 128 and then 64 by arithmetic alone, so a
 * sheet of 256 px frames was cut into quarters and played as a jumping loop.
 * Pure: no DOM, no React. The Gallery card, the Slicer and the flip share it.
 *
 * How it decides:
 *   1. A size this device already knows for the job (its own history) is
 *      used when it fits the picture.
 *   2. Otherwise every size Animate can make (32 to 256 px) that divides the
 *      picture into at least four square cells is a candidate.
 *   3. Each grid line is read from the pixels. Art is a pixel at least half
 *      opaque, and not the sheet's own background color when its four
 *      corners share one opaque color (the magenta fill). A line that runs
 *      through a body has art on both sides in most of the rows where it
 *      meets art: it is a cut. A line between two frames rarely does.
 *   4. A candidate with a cut on any of its lines is wrong. The answer is the
 *      smallest candidate left, and only when every one of its lines is
 *      clearly not a cut and no cell before the last one with art is empty.
 *      Anything less sure gives null: the caller shows the still sheet,
 *      which is better than a loop that jumps.
 */

import { ADVANCED_ANIM_MAX_SIZE, ADVANCED_ANIM_MIN_SIZE } from '@/lib/styleRegistry';

export interface SheetPixels {
  width: number;
  height: number;
  /** RGBA, row-major, 4 bytes a pixel (ImageData.data). */
  data: Uint8ClampedArray | Uint8Array;
}

export interface SheetFrameSize {
  /** The square frame's side, in px. */
  frameSize: number;
  /** Frames to play, read row-major: the job's own count when this device
   *  knows it, else every cell up to the last one with art. */
  frames: number;
}

/** What this device's own history knows of the job, if anything. */
export interface KnownFrames {
  frameSize?: number;
  frameCount?: number;
}

/** The fewest frames Animate makes (src/lib/animateConfig.ts). */
const MIN_FRAMES = 4;
/** A pixel at least this opaque is art (or background, by its color). */
const OPAQUE = 128;
/** How far, per channel, a pixel may be from the corner color and still be
 *  background. */
const BACKGROUND_TOLERANCE = 40;
/** A line needs this many rows (or columns) that meet art to say anything. */
const MIN_EVIDENCE = 8;
/** Share of a line's art rows with art on both sides: at or above, a cut. */
export const CUT_AT = 0.7;
/** At or below, clearly not a cut. In between, not sure. */
export const CLEAR_AT = 0.35;

const isPositiveInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;

/** Every size Animate can make that splits the picture into at least four
 *  square cells, smallest first. */
export function frameSizeCandidates(width: number, height: number): number[] {
  const out: number[] = [];
  if (!isPositiveInt(width) || !isPositiveInt(height)) return out;
  for (let s = ADVANCED_ANIM_MIN_SIZE; s <= ADVANCED_ANIM_MAX_SIZE; s++) {
    if (width % s === 0 && height % s === 0 && (width / s) * (height / s) >= MIN_FRAMES) out.push(s);
  }
  return out;
}

/** 1 where a pixel is art, 0 where it is clear or the sheet's background. */
export function artMask(sheet: SheetPixels): Uint8Array {
  const { width: w, height: h, data } = sheet;
  const mask = new Uint8Array(w * h);
  const at = (x: number, y: number) => (y * w + x) * 4;
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  const c0 = corners[0];
  const near = (i: number, j: number) =>
    Math.abs(data[i] - data[j]) <= BACKGROUND_TOLERANCE &&
    Math.abs(data[i + 1] - data[j + 1]) <= BACKGROUND_TOLERANCE &&
    Math.abs(data[i + 2] - data[j + 2]) <= BACKGROUND_TOLERANCE;
  const filled = corners.every((i) => data[i + 3] >= OPAQUE && near(i, c0));
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    if (data[i + 3] < OPAQUE) continue;
    if (filled && near(i, c0)) continue;
    mask[p] = 1;
  }
  return mask;
}

type LineVerdict = 'cut' | 'clear' | 'unsure';

/** The verdict of the grid line just before column (or row) `p`. */
function lineVerdict(mask: Uint8Array, w: number, h: number, p: number, vertical: boolean): LineVerdict {
  let both = 0;
  let either = 0;
  const n = vertical ? h : w;
  for (let k = 0; k < n; k++) {
    const a = vertical ? mask[k * w + p - 1] : mask[(p - 1) * w + k];
    const b = vertical ? mask[k * w + p] : mask[p * w + k];
    if (a || b) either++;
    if (a && b) both++;
  }
  if (either < MIN_EVIDENCE) return 'clear';
  const share = both / either;
  if (share >= CUT_AT) return 'cut';
  if (share <= CLEAR_AT) return 'clear';
  return 'unsure';
}

/** Whether cell `c` (row-major) of a grid of `size` px has any art. */
function cellHasArt(mask: Uint8Array, w: number, size: number, c: number): boolean {
  const cols = w / size;
  const x0 = (c % cols) * size;
  const y0 = Math.floor(c / cols) * size;
  for (let y = y0; y < y0 + size; y++) {
    for (let x = x0; x < x0 + size; x++) {
      if (mask[y * w + x]) return true;
    }
  }
  return false;
}

/** Cells to the last one with art, read row-major (at least one). */
function framesWithArt(mask: Uint8Array, w: number, h: number, size: number): number {
  let last = 0;
  for (let c = 0; c < (w / size) * (h / size); c++) if (cellHasArt(mask, w, size, c)) last = c + 1;
  return Math.max(1, last);
}

/**
 * The frame size of an Animate sheet with no recorded size, or null when the
 * pixels do not say it clearly (show the still sheet then).
 */
export function animateSheetFrameSize(sheet: SheetPixels, known?: KnownFrames | null): SheetFrameSize | null {
  const { width: w, height: h, data } = sheet;
  if (!isPositiveInt(w) || !isPositiveInt(h) || data.length < w * h * 4) return null;

  // 1. This device's own record of the job.
  if (known && isPositiveInt(known.frameSize) && w % known.frameSize === 0 && h % known.frameSize === 0) {
    const cells = (w / known.frameSize) * (h / known.frameSize);
    const count = isPositiveInt(known.frameCount) && known.frameCount <= cells ? known.frameCount : null;
    if (count !== null) return { frameSize: known.frameSize, frames: count };
    if (cells >= MIN_FRAMES) {
      return { frameSize: known.frameSize, frames: framesWithArt(artMask(sheet), w, h, known.frameSize) };
    }
  }

  // 2 to 4. The pixels.
  const candidates = frameSizeCandidates(w, h);
  if (candidates.length === 0) return null;
  const mask = artMask(sheet);
  if (!mask.some((v) => v === 1)) return null;
  const verdicts = new Map<string, LineVerdict>();
  const verdictAt = (p: number, vertical: boolean) => {
    const key = `${vertical ? 'x' : 'y'}${p}`;
    let v = verdicts.get(key);
    if (v === undefined) {
      v = lineVerdict(mask, w, h, p, vertical);
      verdicts.set(key, v);
    }
    return v;
  };
  for (const s of candidates) {
    let worst: LineVerdict = 'clear';
    for (let x = s; x < w && worst !== 'cut'; x += s) {
      const v = verdictAt(x, true);
      if (v === 'cut' || (v === 'unsure' && worst === 'clear')) worst = v;
    }
    for (let y = s; y < h && worst !== 'cut'; y += s) {
      const v = verdictAt(y, false);
      if (v === 'cut' || (v === 'unsure' && worst === 'clear')) worst = v;
    }
    if (worst === 'cut') continue;
    if (worst === 'unsure') return null;
    const frames = framesWithArt(mask, w, h, s);
    // An empty cell before the last one with art: the cells are likely
    // smaller than the frames, as when the figure keeps to one part of each
    // frame and clears the smaller grid's lines (REV 2026-12-29-122,
    // REV-GFS-M1). Not sure, so the still sheet.
    for (let c = 0; c < frames; c++) if (!cellHasArt(mask, w, s, c)) return null;
    return frames >= 2 ? { frameSize: s, frames } : null;
  }
  return null;
}
