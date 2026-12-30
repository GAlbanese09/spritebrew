/**
 * The editor's Clean leftover background on every frame at once (DESIGN's
 * ticket leftover-on-open, sections 7 and 8; HQ 2026-12-30-086): one act for
 * pink, the other key colors and white.
 * - **Pink and the key colors:** the editor's leftover scan, frame by frame,
 *   with the other frames' key scans and pocket signs (editorLeftover).
 * - **A white sticker ring:** the ring test (outlineClean), taken when found.
 * - **White patches:** rule R8 across the frames (whitePatches): taken when
 *   sure, marked when not.
 * What a frame's scan marks (SETTLE_ASK) and the white it marks are left,
 * named by pixel, for the person's second press ("Clean the marked pixels
 * too"). In slices, a turn of the page between pieces; null once `stopped`.
 */
import { applyLeftoverSteps, cachedArtPixelReadSteps, cachedKeyScan, holdsGreenBlueCyan, holdsLeftoverColour, pocketSignsInSlices, scanLeftoverInSlices, type LeftoverScan } from './editorLeftover';
import { sheetArtPixel, KEY_NAMES, type FrameKeyScan, type KeyName } from './keyResidue';
import { SETTLE_ASK, stepsInSlices, type PocketSign } from './leftoverSettle';
import { OUTLINE_CLEAR, scanOutline } from './outlineClean';
import { whitePatchSteps, WHITE_ASK, WHITE_TAKE } from './whitePatches';

/** One frame's clean. */
export interface FrameClean {
  /** The cleaned pixels, or null when nothing in this frame changes. */
  out: Uint8ClampedArray | null;
  /** Pixels the clean changes: cleared, despilled or filled. */
  taken: number;
  /** Of those, white (a ring or a patch). */
  white: number;
  /** The pixels left and marked, by index. */
  marked: Int32Array;
  /** Of those, how many are white. */
  whiteMarked: number;
  /** The leftover scan's own counts, for the words. */
  cleared: number;
  despilled: number;
  filled: number;
  /** With `only`, that frame's leftover scan and the white taken (1). */
  scan?: LeftoverScan | null;
  whiteTaken?: Uint8Array;
}

export interface SheetClean {
  frames: FrameClean[];
  /** Key colors the clean takes, in KEY_NAMES order, over every frame. */
  colors: KeyName[];
  /** Green, blue or cyan left as art, over every frame. */
  left: KeyName[];
}

/** Steps whose answer may be null, boxed, so a stop (null) is told apart. */
function* boxed<T>(steps: Generator<void, T, void>): Generator<void, { value: T }, void> {
  return { value: yield* steps };
}

/** Clears a pixel to see-through, its color too, so nothing hides under it. */
function clearAt(px: Uint8ClampedArray, p: number): void {
  px[p * 4] = 0;
  px[p * 4 + 1] = 0;
  px[p * 4 + 2] = 0;
  px[p * 4 + 3] = 0;
}

export async function cleanSheetInSlices(
  frames: readonly Uint8ClampedArray[],
  W: number,
  H: number,
  turn: () => Promise<void>,
  stopped: () => boolean,
  opts: { only?: number } = {}
): Promise<SheetClean | null> {
  const N = W * H;
  if (frames.length === 0 || W <= 0 || H <= 0 || frames.some((f) => f.length !== N * 4)) return { frames: [], colors: [], left: [] };
  // The art pixel across the frames, as the editor's Clean counts it.
  const reads: (number | null)[] = [];
  for (const f of frames) {
    await turn();
    if (stopped()) return null;
    // In steps: two reads of a big frame are a long piece (AUDIT S7-M1).
    const read = await stepsInSlices(boxed(cachedArtPixelReadSteps(f, W, H)), turn, stopped);
    if (!read) return null;
    reads.push(read.value);
  }
  const size = sheetArtPixel(reads);
  // White patches across the frames, before anything changes.
  const white = await stepsInSlices(whitePatchSteps(frames.map((data) => ({ width: W, height: H, data })), size), turn, stopped);
  if (!white) return null;
  // Each frame's leftover scan, with the others' key scans and pocket signs.
  const keys = frames.map((f) => holdsGreenBlueCyan(f));
  const pockets: (readonly PocketSign[])[] = [];
  for (const f of frames) {
    await turn();
    if (stopped()) return null;
    const signs = holdsLeftoverColour(f) ? await pocketSignsInSlices(f, W, H, size, turn, stopped) : [];
    if (!signs) return null;
    pockets.push(signs);
  }
  const out: FrameClean[] = [];
  const colors = new Set<KeyName>(), left = new Set<KeyName>();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    // Show marks reads one frame; the white finder and the signs still read all.
    if (opts.only !== undefined && i !== opts.only) {
      out.push({ out: null, taken: 0, white: 0, marked: new Int32Array(0), whiteMarked: 0, cleared: 0, despilled: 0, filled: 0 });
      continue;
    }
    await turn();
    if (stopped()) return null;
    let scan: LeftoverScan | null = null;
    if (holdsLeftoverColour(f)) {
      const others: FrameKeyScan[] = [];
      if (keys[i]) for (let j = 0; j < frames.length; j++) if (j !== i) others.push(cachedKeyScan(frames[j], W, H, size));
      scan = await scanLeftoverInSlices(f, W, H, size, others, pockets.filter((_, j) => j !== i), turn, stopped);
      if (!scan) return null;
      for (const c of scan.colors) colors.add(c);
      for (const c of scan.left) left.add(c);
    }
    await turn();
    if (stopped()) return null;
    const ring = scanOutline(f, W, H);
    await turn();
    if (stopped()) return null;
    const wm = white[i];
    const changes = (scan ? scan.clear + scan.despill + scan.fill : 0) > 0;
    // White the ring test or the patch finder takes. The leftover scan
    // changes only key-colored pixels, so none is counted twice.
    const whiteMask = opts.only === i ? new Uint8Array(N) : null;
    let whiteTaken = 0;
    for (let p = 0; p < N; p++) {
      if (ring.kinds[p] !== OUTLINE_CLEAR && wm[p] !== WHITE_TAKE) continue;
      if (whiteMask) whiteMask[p] = 1;
      whiteTaken++;
    }
    const next = changes || whiteTaken > 0 ? new Uint8ClampedArray(f) : null;
    if (next && scan && changes) {
      const done = await stepsInSlices(applyLeftoverSteps(next, scan), turn, stopped);
      if (!done) return null;
    }
    await turn();
    if (stopped()) return null;
    if (next) for (let p = 0; p < N; p++) if (ring.kinds[p] === OUTLINE_CLEAR || wm[p] === WHITE_TAKE) clearAt(next, p);
    await turn();
    if (stopped()) return null;
    // Marked: the scan's unsure pink, and white the finder could not tell,
    // where nothing above took the pixel.
    const marked: number[] = [];
    let whiteMarked = 0;
    for (let p = 0; p < N; p++) {
      if (ring.kinds[p] === OUTLINE_CLEAR || wm[p] === WHITE_TAKE) continue;
      if (scan && scan.kinds[p] === SETTLE_ASK) marked.push(p);
      else if (wm[p] === WHITE_ASK) { marked.push(p); whiteMarked++; }
    }
    out.push({
      out: next,
      taken: (scan ? scan.clear + scan.despill + scan.fill : 0) + whiteTaken,
      white: whiteTaken,
      marked: Int32Array.from(marked),
      whiteMarked,
      cleared: scan ? scan.clear : 0,
      despilled: scan ? scan.despill : 0,
      filled: scan ? scan.fill : 0,
      ...(whiteMask ? { scan, whiteTaken: whiteMask } : {}),
    });
  }
  return { frames: out, colors: KEY_NAMES.filter((c) => colors.has(c)), left: KEY_NAMES.filter((c) => left.has(c)) };
}

/**
 * The second press: clears every marked pixel that still holds the color it
 * had when Clean marked it (a pixel drawn over since is the person's, and
 * stays). Returns the new pixels, or null when nothing changes, and how many.
 */
export function cleanMarkedPixels(px: Uint8ClampedArray, marked: Int32Array, colors: Uint32Array): { out: Uint8ClampedArray | null; n: number } {
  let n = 0;
  let out: Uint8ClampedArray | null = null;
  for (let k = 0; k < marked.length; k++) {
    const p = marked[k];
    if (rgbaAt(px, p) !== colors[k] || px[p * 4 + 3] === 0) continue;
    if (!out) out = new Uint8ClampedArray(px);
    clearAt(out, p);
    n++;
  }
  return { out, n };
}

/** A pixel's RGBA as one number, to tell whether it changed since. */
export function rgbaAt(px: Uint8ClampedArray | Uint8Array, p: number): number {
  return ((px[p * 4] << 24) | (px[p * 4 + 1] << 16) | (px[p * 4 + 2] << 8) | px[p * 4 + 3]) >>> 0;
}

/** One frame's clean as found, to be made later on the pixels that still
 *  hold what they held then (DESIGN's ticket leftover-on-open, section 4). */
export interface RecordedFrame {
  /** The pixels the clean changes, with their color before and after. */
  idx: Int32Array;
  before: Uint32Array;
  after: Uint32Array;
  /** Of the changes, white taken. */
  white: number;
  /** The pixels it marks, with their color then. */
  marked: Int32Array;
  markedRgba: Uint32Array;
  whiteMarked: number;
}

/** A clean found on frames as they were, by frame (null: nothing to change
 *  or mark there), with the key colors it takes and leaves. */
export interface RecordedClean {
  frames: (RecordedFrame | null)[];
  colors: number;
  left: KeyName[];
}

/** cleanSheetInSlices' answer kept as changes by pixel, against the frames it read. */
export function recordedClean(frames: readonly Uint8ClampedArray[], r: SheetClean): RecordedClean {
  return {
    colors: r.colors.length,
    left: [...r.left],
    frames: r.frames.map((f, i) => {
      const px = frames[i];
      const idx: number[] = [];
      if (f.out) for (let p = 0; p * 4 < px.length; p++) if (rgbaAt(px, p) !== rgbaAt(f.out, p)) idx.push(p);
      if (idx.length === 0 && f.marked.length === 0) return null;
      const out = f.out ?? px;
      return {
        idx: Int32Array.from(idx),
        before: Uint32Array.from(idx, (p) => rgbaAt(px, p)),
        after: Uint32Array.from(idx, (p) => rgbaAt(out, p)),
        white: f.white,
        marked: f.marked,
        markedRgba: Uint32Array.from(f.marked, (p) => rgbaAt(px, p)),
        whiteMarked: f.whiteMarked,
      };
    }),
  };
}

/** Makes a recorded frame's changes on `px` where each pixel still holds the
 *  color it had: a pixel drawn over since is the person's, and stays. The new
 *  pixels (null when none change) and how many. */
export function applyRecorded(px: Uint8ClampedArray, f: RecordedFrame): { out: Uint8ClampedArray | null; n: number } {
  let out: Uint8ClampedArray | null = null;
  let n = 0;
  for (let k = 0; k < f.idx.length; k++) {
    const p = f.idx[k];
    if (p * 4 + 3 >= px.length || rgbaAt(px, p) !== f.before[k]) continue;
    if (!out) out = new Uint8ClampedArray(px);
    const c = f.after[k];
    out[p * 4] = c >>> 24;
    out[p * 4 + 1] = (c >>> 16) & 255;
    out[p * 4 + 2] = (c >>> 8) & 255;
    out[p * 4 + 3] = c & 255;
    n++;
  }
  return { out, n };
}
