// The result check's picture side for the Animate card
// (design/tickets/result-check.md, draft 2, section 1): the sheet cut into
// frames by the card's loop geometry, the background keyed the way the
// card's background removal reads it, the start decoded, then the library.
// The helpers above runResultCheck are pure; runResultCheck needs a DOM.
// No network: the pictures are the card's own data or object URLs.

import { checkResult, type ResultCheckResult, type RgbaImage } from '@/lib/resultCheck';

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

/**
 * Runs the check on a sheet as delivered, against the start when there is
 * one. Null when a picture does not decode or the sheet cannot hold the
 * geometry: then the card says nothing.
 */
export async function runResultCheck(opts: {
  sheetUrl: string;
  startUrl: string | null;
  geometry: CheckGeometry;
  checkLeftover: boolean;
}): Promise<ResultCheckResult | null> {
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
    return checkResult({
      frames,
      start,
      background: sheetBackground(sheet.data, sheet.width, sheet.height),
      checkLeftover: opts.checkLeftover,
    });
  } catch {
    return null;
  }
}
