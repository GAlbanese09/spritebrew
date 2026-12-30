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
 *      clearly not a cut, no line of half its size inside its cells reads
 *      clear with art on both of its sides inside one cell (else its cells
 *      may hold two frames side by side or stacked: a Jump crosses only
 *      every other line of the true grid, AUDIT 2026-12-29-285; a small
 *      figure on its cell's floor leaves a clear half line too, but with art
 *      on one side only, AUDIT 2026-12-29-307), unless most half lines each
 *      way are cut through the figure itself (a sheet that falls to crumbs,
 *      HQ 2026-12-29-330), and no cell before the last one with art is
 *      empty.
 *      Anything less sure gives null: the caller shows the still sheet,
 *      which is better than a loop that jumps.
 */

import { ADVANCED_ANIM_MAX_SIZE, ADVANCED_ANIM_MIN_SIZE } from '@/lib/styleRegistry';
import { sheetGeometry, type SheetGeometry } from '@/lib/animationGeometry';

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

/** At the grid line just before column (or row) `p`: how many rows (or
 *  columns) meet art, and in how many of them art lies on both sides. */
function lineArt(mask: Uint8Array, w: number, h: number, p: number, vertical: boolean): { both: number; either: number } {
  let both = 0;
  let either = 0;
  const n = vertical ? h : w;
  for (let k = 0; k < n; k++) {
    const a = vertical ? mask[k * w + p - 1] : mask[(p - 1) * w + k];
    const b = vertical ? mask[k * w + p] : mask[p * w + k];
    if (a || b) either++;
    if (a && b) both++;
  }
  return { both, either };
}

/** The verdict of the grid line just before column (or row) `p`. */
function lineVerdict(mask: Uint8Array, w: number, h: number, p: number, vertical: boolean): LineVerdict {
  const { both, either } = lineArt(mask, w, h, p, vertical);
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

/** Line verdicts, read once each. */
function verdictReader(mask: Uint8Array, w: number, h: number): (p: number, vertical: boolean) => LineVerdict {
  const verdicts = new Map<string, LineVerdict>();
  return (p, vertical) => {
    const key = `${vertical ? 'x' : 'y'}${p}`;
    let v = verdicts.get(key);
    if (v === undefined) {
      v = lineVerdict(mask, w, h, p, vertical);
      verdicts.set(key, v);
    }
    return v;
  };
}

/** Whether the box from (x0, y0) up to (x1, y1) has any art. */
function boxHasArt(mask: Uint8Array, w: number, x0: number, y0: number, x1: number, y1: number): boolean {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (mask[y * w + x]) return true;
    }
  }
  return false;
}

/** Whether some cell of `size` that the half line at `p` runs through has art
 *  on both sides of it. */
function artOnBothSides(mask: Uint8Array, w: number, h: number, size: number, p: number, vertical: boolean): boolean {
  const half = size / 2;
  for (let c = 0; c < (vertical ? h : w); c += size) {
    const both = vertical
      ? boxHasArt(mask, w, p - half, c, p, c + size) && boxHasArt(mask, w, p, c, p + half, c + size)
      : boxHasArt(mask, w, c, p - half, c + size, p) && boxHasArt(mask, w, c, p, c + size, p + half);
    if (both) return true;
  }
  return false;
}

/** Whether cells of `size` may hold two frames side by side or stacked: half
 *  the size is a candidate too, and one of its lines inside these cells reads
 *  clear with art on both of its sides inside one cell. Twice the true size
 *  passes the other checks when the art crosses only every other line of the
 *  true grid: a Jump puts feet over one row line and a head under the next,
 *  and the line between is clear (AUDIT 2026-12-29-285, GF1-M1). A figure
 *  shorter than half its cell, standing on its floor, leaves the top half of
 *  every cell empty: that half line reads clear too, but it is no gap between
 *  two frames, so it does not count (AUDIT 2026-12-29-307, GF2-L1). */
function halfLineClear(mask: Uint8Array, verdictAt: (p: number, vertical: boolean) => LineVerdict, w: number, h: number, size: number, candidates: readonly number[]): boolean {
  const half = size / 2;
  if (!candidates.includes(half)) return false;
  // Half the true size is cut through the figure down and across; twice the
  // true size keeps its half lines clear at least one way. So when most half
  // lines each way are such cuts, one clear line (debris with crumbs below it
  // and dust above it) does not outvote them (HQ 2026-12-29-330, George's
  // Destroy sheet).
  if (mostlyCut(mask, verdictAt, w, h, size, true) && mostlyCut(mask, verdictAt, w, h, size, false)) return false;
  for (let x = half; x < w; x += size) if (verdictAt(x, true) === 'clear' && artOnBothSides(mask, w, h, size, x, true)) return true;
  for (let y = half; y < h; y += size) if (verdictAt(y, false) === 'clear' && artOnBothSides(mask, w, h, size, y, false)) return true;
  return false;
}

/** Whether at least half of the half lines of `size` one way (down when
 *  `vertical`) are cuts with art along a quarter of `size` or more: the
 *  figure itself runs across them, not a sword or a beam in a few rows. */
function mostlyCut(mask: Uint8Array, verdictAt: (p: number, vertical: boolean) => LineVerdict, w: number, h: number, size: number, vertical: boolean): boolean {
  let lines = 0;
  let cuts = 0;
  for (let p = size / 2; p < (vertical ? w : h); p += size) {
    lines++;
    if (verdictAt(p, vertical) === 'cut' && lineArt(mask, w, h, p, vertical).either >= size / 4) cuts++;
  }
  return lines > 0 && 2 * cuts >= lines;
}

/** The same question for a size found some other way, as the Slicer's general
 *  detection finds one: true means do not trust it for an Animate sheet. */
export function mayHoldTwoFrames(sheet: SheetPixels, size: number): boolean {
  const { width: w, height: h, data } = sheet;
  if (!isPositiveInt(w) || !isPositiveInt(h) || !isPositiveInt(size) || data.length < w * h * 4 || w % size !== 0 || h % size !== 0) return false;
  const mask = artMask(sheet);
  return halfLineClear(mask, verdictReader(mask, w, h), w, h, size, frameSizeCandidates(w, h));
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
  const verdictAt = verdictReader(mask, w, h);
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
    // These cells may hold two frames each: not sure, so the still sheet.
    if (halfLineClear(mask, verdictAt, w, h, s, candidates)) return null;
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

/** What the Slicer knows when it opens an Animate sheet. */
export interface AnimateSlicerInput {
  imageW: number;
  imageH: number;
  /** The size handed over (the result card, or the Gallery card that read it). */
  hintedFrameSize?: number;
  hintedFrameCount?: number;
  /** The sheet's pixels once loaded; null before. */
  pixels: SheetPixels | null;
}

/**
 * The Slicer's own read of an Animate sheet (AUDIT 2026-12-29-285, GF1-L1):
 * the size handed over when there is one, with its count, and no pixels
 * needed; else, once the pixels are loaded, the size read from them. Null
 * when neither says it: the Slicer then runs its general detection, which
 * the person can correct.
 */
export function animateSlicerGeometry(input: AnimateSlicerInput): SheetGeometry | null {
  const { imageW, imageH, hintedFrameSize, hintedFrameCount, pixels } = input;
  if (hintedFrameSize !== undefined) {
    return sheetGeometry({ imageW, imageH, frameSize: hintedFrameSize, frameCount: hintedFrameCount });
  }
  if (!pixels) return null;
  const read = animateSheetFrameSize(pixels);
  return read ? sheetGeometry({ imageW: pixels.width, imageH: pixels.height, frameSize: read.frameSize, frameCount: read.frames }) : null;
}
