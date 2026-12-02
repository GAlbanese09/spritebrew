/**
 * The editor's Show and Clean leftover background, in every key color
 * (George, Nov 11, 2026: "What if the other tool is unable to do it because
 * it's focused on Megenta? 1 it should be expanded"; HQ 2026-11-11-065 and
 * -068; DESIGN ticket editor-magic-fix, Part 1).
 *
 * The editor's clean saw magenta only (residueCleanup). George's elf came
 * back with bright green specks along her outline, and art is often drawn at
 * more than one image pixel per art pixel, where a 3 px reach finds nothing
 * (BUILD-2 build/magic-fix/scale4-out.txt, Nov 11). So:
 *
 * - Magenta, as before: residueCleanup's color test, its despill of dark
 *   enclosed pixels, and no protected palette (the editor does not know the
 *   character a picture was made from).
 * - Green, blue and cyan: keyResidue's near-pure test, as the /upload clean
 *   finds them, a faint pixel counting when it joins a sure one. Art uses
 *   these colors too (cyan eyes, a blue gem, a 1 px glow: AUDIT four-hue
 *   clean r1 M1), so each is judged as /upload judges a sheet (keyFindings,
 *   across the editor's frames, every key known): a color that sits as a
 *   background leaves it, in many places on the cut edge, a small share of
 *   the picture, is taken whole, on the edge or closed in; one that looks
 *   like part of the art is left alone.
 * - Shape, for all four: a run is leftover when every pixel in it is within
 *   RESIDUE_REACH art pixels of art of another color. The reach is counted
 *   in the picture's art pixels (keyResidue's artPixelRead), so art drawn at
 *   4 image pixels per art pixel is judged as art drawn at 1. A thicker run,
 *   or one that strays from the art, is left whole.
 *
 * Show marks exactly what Clean changes: both read one scan. Clean is the
 * person's ask, one undo step; nothing here runs on its own.
 *
 * Pure, on RGBA data, so it is tested offline
 * (scripts/editor-leftover-test.mjs).
 */

import { magentaExcess } from './fillCleanup';
import { isResidueColour, scanResidue, OVERLAY_CLEAR, OVERLAY_DESPILL, RESIDUE_CLEAR, RESIDUE_DESPILL, RESIDUE_REACH, type Rgb } from './residueCleanup';
import { artPixelRead, artPixelSize, keyFindings, keyIndexOf, pixelsWord, scanKeyFrame, ART_PIXEL_MAX, KEY_NAMES, ROW_IDS, ROW_KEY, type FrameKeyScan, type KeyName } from './keyResidue';

// ---- The words (DESIGN ticket editor-magic-fix, Part 1) ----

export const SHOW_LEFTOVER_LABEL = 'Show leftover background';
export const CLEAN_LEFTOVER_LABEL = 'Clean leftover background';
/** Said when a clean finds nothing. */
export const NO_LEFTOVER_LINE = 'No leftover background found.';
/** Said after a clean: "Cleaned 23 pixels", with "(2 colors)" when it took
 *  more than one key color. */
export function cleanedLeftoverLine(pixels: number, colors: number): string {
  return colors > 1 ? `Cleaned ${pixelsWord(pixels)} (${colors} colors)` : `Cleaned ${pixelsWord(pixels)}`;
}

/** "green", "green and cyan", "green, blue and cyan". */
function namesOf(keys: readonly KeyName[]): string {
  if (keys.length <= 1) return keys.join('');
  return `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
}

/**
 * What the toast says after a clean (DESIGN 2026-12-02-061): as before when
 * it left no green, blue or cyan as art; otherwise "Nothing cleaned." or the
 * count, then the colors left and the way out.
 */
export function cleanToast(pixels: number, colors: number, left: readonly KeyName[]): string {
  if (left.length === 0) return pixels === 0 ? NO_LEFTOVER_LINE : cleanedLeftoverLine(pixels, colors);
  const many = left.length > 1;
  const start = pixels === 0 ? 'Nothing cleaned.' : `${cleanedLeftoverLine(pixels, colors)}.`;
  return `${start} The ${namesOf(left)} here ${many ? 'look' : 'looks'} like part of your art, so ${many ? 'they were' : 'it was'} left. If ${many ? "they aren't" : "it isn't"}, Erase area takes each speck in one click.`;
}

/** How long that toast stays when it names a color left: three sentences
 *  (DESIGN 2026-12-02-061). */
export const LEFT_TOAST_MS = 6000;

// ---- The scan ----

const CYAN = KEY_NAMES.indexOf('cyan');
/** Every key counts as one the page knows: in the editor the person asks for
 *  the clean, so only the shape and the evidence decide (keyFindings). */
const ALL_KEYS: ReadonlySet<KeyName> = new Set(KEY_NAMES);

export interface LeftoverScan {
  width: number;
  height: number;
  /** One entry per pixel: 0, RESIDUE_CLEAR (made transparent) or
   *  RESIDUE_DESPILL (dark magenta that loses its magenta). */
  kinds: Uint8Array;
  /** One entry per pixel a clean changes: 1 + its key's index in KEY_NAMES;
   *  0 elsewhere. */
  keys: Uint8Array;
  clear: number;
  despill: number;
  /** The key colors a clean takes, in KEY_NAMES order. */
  colors: KeyName[];
  /** The green, blue or cyan seen in leftover-shaped runs but left as part
   *  of the art, in KEY_NAMES order: what Clean says it left. */
  left: KeyName[];
  /** Image pixels per art pixel the reach was counted in. */
  artPixel: number;
}

/** Whether any visible pixel is a color the scan looks at: residue magenta
 *  or a key color. Most pictures hold none, and need no more work. */
export function holdsLeftoverColour(px: Uint8ClampedArray | Uint8Array): boolean {
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    if (isResidueColour(px[i], px[i + 1], px[i + 2]) || keyIndexOf(px[i], px[i + 1], px[i + 2]) >= 0) return true;
  }
  return false;
}

/** An art pixel as given, kept to what keyResidue reads (1 to ART_PIXEL_MAX);
 *  the picture's own read when none is given. */
function artPixelOf(px: Uint8ClampedArray | Uint8Array, W: number, H: number, artPixel?: number): number {
  if (artPixel === undefined || !Number.isFinite(artPixel)) return artPixelSize(px, W, H);
  return Math.min(ART_PIXEL_MAX, Math.max(1, Math.floor(artPixel)));
}

/**
 * Finds the leftover background in a W x H RGBA picture without changing it:
 * what Show marks and Clean changes. `artPixel` is the picture's (the editor
 * reads it across its frames); without it the picture's own read is used.
 * `others` are the key scans of the animation's other frames at the same art
 * pixel (cachedKeyScan): with the picture's own, the evidence that a green,
 * blue or cyan is a background left behind and not part of the art.
 */
export function scanLeftover(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  artPixel?: number,
  others: Iterable<FrameKeyScan> = []
): LeftoverScan {
  const N = W * H;
  const kinds = new Uint8Array(N);
  const keys = new Uint8Array(N);
  const scan: LeftoverScan = { width: W, height: H, kinds, keys, clear: 0, despill: 0, colors: [], left: [], artPixel: 1 };
  if (N === 0 || px.length < N * 4 || !holdsLeftoverColour(px)) return scan;
  const size = artPixelOf(px, W, H, artPixel);
  scan.artPixel = size;
  const taken = new Set<number>();

  // Magenta, by residueCleanup, its reach in art pixels.
  const m = scanResidue(px, W, H, [], { reach: RESIDUE_REACH * size });
  if (m.clear + m.despill > 0) {
    for (let p = 0; p < N; p++) {
      const k = m.kinds[p];
      if (k !== RESIDUE_CLEAR && k !== RESIDUE_DESPILL) continue;
      kinds[p] = k;
      keys[p] = 1;
      if (k === RESIDUE_CLEAR) scan.clear++;
      else scan.despill++;
    }
    taken.add(0);
  }

  // Green, blue and cyan, by keyResidue at the same art pixel. Its magenta
  // rows are left to the scan above. A row is taken in this frame when some
  // of its runs here touch the cut edge (a frame that holds it only inside
  // the art keeps it, whatever the other frames hold: AUDIT four-hue clean
  // r2 L1), and the frames show it as leftover, or, when the others hold it
  // in too few places, this frame does on its own.
  const k = scanKeyFrame(px, W, H, size);
  const sheet = new Map<string, FrameKeyScan>([['', k]]);
  let n = 0;
  for (const o of others) sheet.set(String(++n), o);
  const verdict = new Map(keyFindings(sheet, undefined, ALL_KEYS).map((f) => [ROW_IDS.indexOf(f.row), f.art]));
  const own = n === 0 ? verdict : new Map(keyFindings(new Map([['', k]]), undefined, ALL_KEYS).map((f) => [ROW_IDS.indexOf(f.row), f.art]));
  const leftover = new Set<number>();
  const seen = new Set<number>();
  for (let r = 0; r < ROW_IDS.length; r++) {
    if (ROW_KEY[r] === 0 || k.counts[r].edge + k.counts[r].inside === 0) continue;
    seen.add(ROW_KEY[r]);
    const v = verdict.get(r);
    if (k.counts[r].edgeRuns > 0 && (v === null || (v === 'few' && own.get(r) === null))) leftover.add(r);
  }
  for (let p = 0; p < N; p++) {
    const mark = k.marks[p];
    if (mark === 0) continue;
    const key = ROW_KEY[mark - 1];
    if (!leftover.has(mark - 1) || kinds[p] !== 0) continue;
    kinds[p] = RESIDUE_CLEAR;
    keys[p] = key + 1;
    scan.clear++;
    taken.add(key);
  }
  scan.colors = KEY_NAMES.filter((_, i) => taken.has(i));
  scan.left = KEY_NAMES.filter((_, i) => seen.has(i) && !taken.has(i));
  return scan;
}

/** Makes the changes a scan of this picture found, in place. */
export function applyLeftover(px: Uint8ClampedArray | Uint8Array, scan: LeftoverScan): void {
  for (let p = 0, i = 0; p < scan.kinds.length; p++, i += 4) {
    const k = scan.kinds[p];
    if (k === RESIDUE_CLEAR) {
      // Color too, so no key color hides under the transparency.
      px[i] = 0;
      px[i + 1] = 0;
      px[i + 2] = 0;
      px[i + 3] = 0;
    } else if (k === RESIDUE_DESPILL) {
      const excess = magentaExcess(px[i], px[i + 1], px[i + 2]);
      px[i] -= excess;
      px[i + 2] -= excess;
    }
  }
}

/**
 * Cleans the leftover background in place and says what changed: pixels
 * made transparent, dark magenta pixels despilled, and how many key colors
 * it took. A second clean changes nothing.
 */
export function cleanLeftover(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  artPixel?: number
): { cleared: number; despilled: number; colors: number } {
  const scan = scanLeftover(px, W, H, artPixel);
  if (scan.clear + scan.despill === 0) return { cleared: 0, despilled: 0, colors: 0 };
  applyLeftover(px, scan);
  return { cleared: scan.clear, despilled: scan.despill, colors: scan.colors.length };
}

/** Show's mark for a cyan key that Clean removes: red, cyan's opposite, which
 *  reads as "goes". A cyan mark could not be seen on it, and yellow means
 *  filled in the editor (AUDIT four-hue clean r1 L1; DESIGN 2026-12-02-057). */
export const OVERLAY_CYAN_KEY: Rgb = [0xe8, 0x34, 0x1c];

/**
 * Show's layer for a scan, as W x H RGBA: cyan on every pixel a clean makes
 * transparent, red on a cyan key it makes transparent, yellow on every pixel
 * it despills; transparent elsewhere.
 */
export function leftoverOverlay(scan: LeftoverScan): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(scan.width * scan.height * 4);
  const n = Math.min(scan.kinds.length, scan.width * scan.height);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const k = scan.kinds[p];
    if (k === 0) continue;
    const c = k === RESIDUE_DESPILL ? OVERLAY_DESPILL : scan.keys[p] === CYAN + 1 ? OVERLAY_CYAN_KEY : OVERLAY_CLEAR;
    out[i] = c[0];
    out[i + 1] = c[1];
    out[i + 2] = c[2];
    out[i + 3] = 255;
  }
  return out;
}

// ---- The art pixel across an editor's frames ----

const reads = new WeakMap<object, { w: number; h: number; read: number | null }>();

/**
 * artPixelRead, kept per buffer. For buffers that never change (the editor's
 * committed frames, which every edit replaces rather than writes into), so
 * each is read once however often Show scans.
 */
export function cachedArtPixelRead(px: Uint8ClampedArray, W: number, H: number): number | null {
  const hit = reads.get(px);
  if (hit && hit.w === W && hit.h === H) return hit.read;
  const read = artPixelRead(px, W, H);
  reads.set(px, { w: W, h: H, read });
  return read;
}

const keyScans = new WeakMap<object, Map<string, FrameKeyScan>>();

/**
 * scanKeyFrame at an art pixel, kept per buffer and size, for the same
 * never-changing buffers: an animation's other frames, read once each
 * however often Show scans the frame showing.
 */
export function cachedKeyScan(px: Uint8ClampedArray, W: number, H: number, artPixel: number): FrameKeyScan {
  let bySize = keyScans.get(px);
  if (!bySize) {
    bySize = new Map();
    keyScans.set(px, bySize);
  }
  const at = `${W}x${H}@${artPixel}`;
  let scan = bySize.get(at);
  if (!scan) {
    scan = scanKeyFrame(px, W, H, artPixel);
    bySize.set(at, scan);
  }
  return scan;
}
