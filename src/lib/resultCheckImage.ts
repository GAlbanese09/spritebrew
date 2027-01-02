// The result check's picture side for the Animate card
// (design/tickets/result-check.md, draft 2, section 1): the sheet cut into
// frames by the card's loop geometry, the background keyed the way the
// card's background removal reads it, the start decoded, then the library.
// The helpers above runResultCheck are pure; runResultCheck needs a DOM.
// No network: the pictures are the card's own data or object URLs.

import { checkLooksInSlices, checkResultInSlices, cleanLeftoverInSlices, type LeftoverCleaned, type LookFlags, type ResultCheckResult, type RgbaImage } from '@/lib/resultCheck';
import { turnIfDue } from '@/lib/normalExport';
import { sheetArtPixel } from '@/lib/keyResidue';
import { leftoverArtPixelReadSteps } from '@/lib/artPixelAside';
import type { LookGates } from '@/lib/resultCheckCard';
import { isGecko } from '@/lib/browserEngine';

export interface CheckGeometry {
  frameW: number;
  frameH: number;
  cols: number;
  rows: number;
  frames: number;
}

/** A pixel is see-through below this alpha (as background removal reads it). */
const CLEAR_ALPHA = 10;
/** Background removal's tolerance around the corners' color. */
const KEY_TOLERANCE = 15;

/** The sheet's frames, row-major, as many as the geometry counts; none if
 *  the sheet cannot hold the geometry. */
export function cutFrames(px: Uint8ClampedArray | Uint8Array, W: number, H: number, g: CheckGeometry): RgbaImage[] {
  const { frameW, frameH, cols, frames } = g;
  if (frameW < 1 || frameH < 1 || cols < 1 || frames < 1) return [];
  const rowsNeeded = Math.ceil(frames / cols);
  if (cols * frameW > W || rowsNeeded * frameH > H) return [];
  const out: RgbaImage[] = [];
  for (let i = 0; i < frames; i++) {
    const x0 = (i % cols) * frameW;
    const y0 = Math.floor(i / cols) * frameH;
    const data = new Uint8ClampedArray(frameW * frameH * 4);
    for (let y = 0; y < frameH; y++) {
      const from = ((y0 + y) * W + x0) * 4;
      data.set(px.subarray(from, from + frameW * 4), y * frameW * 4);
    }
    out.push({ width: frameW, height: frameH, data });
  }
  return out;
}

/** Puts the frames named (sheet order, 0-based) back into the sheet, in
 *  place, at the geometry's places: the clean's last step. */
export function pasteFrames(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  g: CheckGeometry,
  frames: readonly RgbaImage[],
  which: readonly number[]
): void {
  const { frameW, frameH, cols } = g;
  for (const i of which) {
    const f = frames[i];
    if (!f || f.width !== frameW || f.height !== frameH) continue;
    const x0 = (i % cols) * frameW;
    const y0 = Math.floor(i / cols) * frameH;
    if (x0 + frameW > W || y0 + frameH > H) continue;
    for (let y = 0; y < frameH; y++) px.set(f.data.subarray(y * frameW * 4, (y + 1) * frameW * 4), ((y0 + y) * W + x0) * 4);
  }
}

function hasClear(px: Uint8ClampedArray | Uint8Array): boolean {
  for (let i = 3; i < px.length; i += 4) if (px[i] < CLEAR_ALPHA) return true;
  return false;
}

function cornerColor(px: Uint8ClampedArray | Uint8Array, W: number, H: number): [number, number, number] {
  const corners = [0, W - 1, (H - 1) * W, (H - 1) * W + W - 1];
  let r = 0, g = 0, b = 0;
  for (const p of corners) {
    r += px[p * 4];
    g += px[p * 4 + 1];
    b += px[p * 4 + 2];
  }
  return [Math.round(r / 4), Math.round(g / 4), Math.round(b / 4)];
}

/** The background color left in an opaque sheet: its four corners' average.
 *  A sheet with see-through pixels has none (they are the background). */
export function sheetBackground(px: Uint8ClampedArray | Uint8Array, W: number, H: number): [number, number, number] | null {
  if (W < 1 || H < 1 || hasClear(px)) return null;
  return cornerColor(px, W, H);
}

/** The start with an opaque background keyed out (its corners' color, within
 *  15 on each channel); a start with see-through pixels is used as it is. */
export function keyedStart(start: RgbaImage): RgbaImage {
  const { width: W, height: H, data } = start;
  if (W < 1 || H < 1 || hasClear(data)) return start;
  const [r, g, b] = cornerColor(data, W, H);
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < out.length; i += 4) {
    if (Math.abs(out[i] - r) <= KEY_TOLERANCE && Math.abs(out[i + 1] - g) <= KEY_TOLERANCE && Math.abs(out[i + 2] - b) <= KEY_TOLERANCE) {
      out[i + 3] = 0;
    }
  }
  return { width: W, height: H, data: out };
}

function decode(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('image'));
    el.src = url;
  });
}

function pixelsOf(el: HTMLImageElement): RgbaImage | null {
  const W = el.naturalWidth;
  const H = el.naturalHeight;
  if (W < 1 || H < 1) return null;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(el, 0, 0);
  return { width: W, height: H, data: ctx.getImageData(0, 0, W, H).data };
}

/** Pixels pixelsInSlices reads between two turns of the page, at most: a
 *  band of rows of a 1024 px sheet a quarter of it high. */
const BAND_PIXELS = 262144;

/** pixelsOf in bands of rows, the page given a turn before each (HQ
 *  2026-12-30-069): the same pixels. The picture is decoded once, as an
 *  ImageBitmap, before it is drawn, so the first band does not decode it
 *  all. Not premultiplied: Chromium's default bitmap changes see-through
 *  pixels of a picture with a color profile inside, and 'none' gives the
 *  picture's own bytes in Chromium and WebKit (HQ 2026-12-30-077). In Gecko,
 *  where that was not checked, and where the browser makes none, the picture
 *  itself is drawn. Null when it cannot be read, or once `stopped` says so. */
async function pixelsInSlices(el: HTMLImageElement, stopped: () => boolean): Promise<RgbaImage | null> {
  const W = el.naturalWidth;
  const H = el.naturalHeight;
  if (W < 1 || H < 1) return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = typeof createImageBitmap === 'function' && !isGecko() ? await createImageBitmap(el, { premultiplyAlpha: 'none' }) : null;
  } catch {
    bitmap = null;
  }
  await turnIfDue();
  if (stopped()) {
    bitmap?.close();
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap?.close();
    return null;
  }
  ctx.drawImage(bitmap ?? el, 0, 0);
  bitmap?.close();
  const data = new Uint8ClampedArray(W * H * 4);
  const band = Math.max(1, Math.floor(BAND_PIXELS / W));
  for (let y = 0; y < H; y += band) {
    await turnIfDue();
    if (stopped()) return null;
    data.set(ctx.getImageData(0, y, W, Math.min(band, H - y)).data, y * W * 4);
  }
  return { width: W, height: H, data };
}

/** Reads a picture's pixels, or null when it does not decode. */
export type PixelsLoader = (url: string) => Promise<RgbaImage | null>;

const loadPixels: PixelsLoader = async (url) => {
  const el = await decode(url).catch(() => null);
  return el ? pixelsOf(el) : null;
};

/** The delivered picture's frames when it has the checked sheet's size and
 *  holds the geometry; else undefined. Pure (AUDIT 2026-12-29-310, FU2-L2). */
export function deliveredFramesFrom(d: RgbaImage | null, sheet: { width: number; height: number }, g: CheckGeometry): RgbaImage[] | undefined {
  if (!d || d.width !== sheet.width || d.height !== sheet.height) return undefined;
  const frames = cutFrames(d.data, d.width, d.height, g);
  return frames.length > 0 ? frames : undefined;
}

/** The delivered sheet's frames, when it is given, is another picture than
 *  the one checked, and has its size; else undefined, and every pink counts
 *  (REV 2026-12-27-047 LO6-L1). The same picture, or none, is not read at
 *  all. The loader is the page's own unless a test hands one in. */
export async function deliveredFramesOf(
  url: string | null,
  sheetUrl: string,
  sheet: RgbaImage,
  g: CheckGeometry,
  load: PixelsLoader = loadPixels,
): Promise<RgbaImage[] | undefined> {
  if (!url || url === sheetUrl) return undefined;
  return deliveredFramesFrom(await load(url), sheet, g);
}

/**
 * Runs the check on a sheet as delivered, against the start when there is
 * one, and the look checks the card's gates allow on the same frames. Null
 * when a picture does not decode or the sheet cannot hold the geometry: then
 * the card says nothing. CHK-L1 (AUDIT ship-6-checks-r1; HQ 2026-12-30-019):
 * after the picture is read the page gets a turn; the leftover check runs in
 * slices and its findings go to onLeftover at once; then the look checks run
 * in slices, all with the Lows' turnIfDue; once `stopped` says the result
 * went, the run ends with null.
 */
export async function runResultCheck(opts: {
  sheetUrl: string;
  /** The sheet as delivered, so pink drawn on a later picture is not leftover. */
  deliveredUrl: string | null;
  startUrl: string | null;
  geometry: CheckGeometry;
  checkLeftover: boolean;
  /** Which look checks run (lookChecksFor, by the result's action). */
  looks: LookGates;
  /** The leftover check's findings, as soon as they are known. */
  onLeftover?: (r: ResultCheckResult) => void;
  /** True once the result was replaced or left: the run stops. */
  stopped?: () => boolean;
}): Promise<(ResultCheckResult & { looks: LookFlags }) | null> {
  const stopped = opts.stopped ?? (() => false);
  try {
    const sheet = pixelsOf(await decode(opts.sheetUrl));
    if (!sheet) return null;
    const frames = cutFrames(sheet.data, sheet.width, sheet.height, opts.geometry);
    if (frames.length === 0) return null;
    let start: RgbaImage | null = null;
    if (opts.startUrl) {
      // A start that does not decode leaves the check to frame 1.
      const el = await decode(opts.startUrl).catch(() => null);
      const decoded = el ? pixelsOf(el) : null;
      start = decoded ? keyedStart(decoded) : null;
    }
    const delivered = await deliveredFramesOf(opts.deliveredUrl, opts.sheetUrl, sheet, opts.geometry);
    const background = sheetBackground(sheet.data, sheet.width, sheet.height);
    await turnIfDue();
    if (stopped()) return null;
    const result = await checkResultInSlices({
      frames,
      start,
      background,
      checkLeftover: opts.checkLeftover,
      delivered,
    }, turnIfDue, stopped);
    if (!result) return null;
    opts.onLeftover?.(result);
    const looks = await checkLooksInSlices({ frames, background, ...opts.looks }, turnIfDue, stopped);
    if (!looks) return null;
    return { ...result, looks };
  } catch {
    return null;
  }
}

/**
 * Cleans the leftover background the check counts on the frames named
 * (resultCheck's cleanLeftover), against the start kept with the result, and
 * returns the cleaned sheet as a PNG data URL with what changed and the frames
 * named that the check still marks on the cleaned picture (AUDIT 2026-12-27-028
 * L2). With nothing changed, no URL, and what it left. Null when a picture
 * does not decode, the sheet cannot hold the geometry, or `stopped` says so:
 * then the card keeps its picture. The work runs in slices, the page given a turn when one is due,
 * as the check does (HQ 2026-12-30-069; CHK-L1).
 */
export async function runLeftoverClean(opts: {
  sheetUrl: string;
  deliveredUrl: string | null;
  startUrl: string | null;
  geometry: CheckGeometry;
  frames: readonly number[];
  checkLeftover: boolean;
  stopped?: () => boolean;
}): Promise<({ url: string | null; left: number[] } & LeftoverCleaned) | null> {
  const stopped = opts.stopped ?? (() => false);
  try {
    if (!opts.startUrl) return null;
    // Each read of a picture is a piece of its own, the sheet's in bands of
    // rows (HQ 2026-12-30-069).
    const el = await decode(opts.sheetUrl);
    const sheet = await pixelsInSlices(el, stopped);
    if (!sheet) return null;
    await turnIfDue();
    if (stopped()) return null;
    const frames = cutFrames(sheet.data, sheet.width, sheet.height, opts.geometry);
    if (frames.length === 0) return null;
    await turnIfDue();
    if (stopped()) return null;
    const decoded = pixelsOf(await decode(opts.startUrl));
    if (!decoded) return null;
    await turnIfDue();
    if (stopped()) return null;
    const start = keyedStart(decoded);
    const delivered = await deliveredFramesOf(opts.deliveredUrl, opts.sheetUrl, sheet, opts.geometry);
    await turnIfDue();
    if (stopped()) return null;
    const background = sheetBackground(sheet.data, sheet.width, sheet.height);
    // The art pixel across the frames, the leftover set aside, so the clean
    // counts sizes as the editor's Clean does (leftoverSettle).
    const reads: (number | null)[] = [];
    for (const f of frames) {
      await turnIfDue();
      if (stopped()) return null;
      const it = leftoverArtPixelReadSteps(f.data, f.width, f.height);
      let r = it.next();
      while (!r.done) {
        await turnIfDue();
        if (stopped()) return null;
        r = it.next();
      }
      reads.push(r.value);
    }
    const artPixel = sheetArtPixel(reads);
    const input = { frames, start, background, checkLeftover: opts.checkLeftover, delivered, artPixel };
    const done = await cleanLeftoverInSlices(input, opts.frames, turnIfDue, stopped);
    if (!done) return null;
    // Nothing changed: no picture, but what it left, for the card's line
    // (DESIGN's ticket leftover-on-open, section 8.1).
    if (done.cleared + done.despilled + done.filled === 0) return { url: null, left: [], ...done };
    const after = await checkResultInSlices(input, turnIfDue, stopped);
    if (!after) return null;
    const left = after.leftover.filter((f) => opts.frames.includes(f));
    await turnIfDue();
    if (stopped()) return null;
    pasteFrames(sheet.data, sheet.width, sheet.height, opts.geometry, frames, opts.frames);
    await turnIfDue();
    if (stopped()) return null;
    const canvas = document.createElement('canvas');
    canvas.width = sheet.width;
    canvas.height = sheet.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(sheet.data), sheet.width, sheet.height), 0, 0);
    await turnIfDue();
    if (stopped()) return null;
    return { url: canvas.toDataURL('image/png'), left, ...done };
  } catch {
    return null;
  }
}
