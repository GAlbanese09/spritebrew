/**
 * The integer compositor (editor parity part 2, specs/editor-parity-2.md
 * section 1; shared with layers later, section 3). Aseprite's own Normal
 * blend (rgba_blender_normal in its doc/blend_funcs.cpp), in whole numbers,
 * so a flattened frame is the same in every browser and matches what
 * Aseprite shows. Pure, no DOM; tested in node by
 * scripts/aseprite-reader-test.mjs.
 */

type Px = Uint8Array | Uint8ClampedArray;

/** Aseprite's MUL_UN8: a times b over 255, rounded, for 0 to 255. */
export function mulUn8(a: number, b: number): number {
  const t = a * b + 0x80;
  return ((t >> 8) + t) >> 8;
}

/**
 * Lays one source pixel (sr, sg, sb, sa) over the RGBA pixel at byte offset
 * di of dst, at opacity 0 to 255, with Aseprite's Normal blend: onto a
 * clear pixel the source keeps its color with its alpha scaled; a clear
 * source leaves the pixel; otherwise the result alpha is Sa + Ba - Sa * Ba
 * and each channel moves from the backdrop toward the source by Sa / Ra,
 * divided as C does, toward zero.
 */
export function blendNormal(dst: Px, di: number, sr: number, sg: number, sb: number, sa: number, opacity: number): void {
  const ba = dst[di + 3];
  if (ba === 0) {
    dst[di] = sr; dst[di + 1] = sg; dst[di + 2] = sb; dst[di + 3] = mulUn8(sa, opacity);
    return;
  }
  if (sa === 0) return;
  const a = mulUn8(sa, opacity);
  const ra = a + ba - mulUn8(ba, a);
  if (ra === 0) return;
  const br = dst[di], bg = dst[di + 1], bb = dst[di + 2];
  dst[di] = br + Math.trunc(((sr - br) * a) / ra);
  dst[di + 1] = bg + Math.trunc(((sg - bg) * a) / ra);
  dst[di + 2] = bb + Math.trunc(((sb - bb) * a) / ra);
  dst[di + 3] = ra;
}

/**
 * Lays a w by h region of src (row width sw, top left at sx, sy) onto dst
 * (row width dw) with its top left at dx, dy, at opacity 0 to 255. The
 * caller has clipped both rectangles. The blend is blendNormal's, written
 * out in the loop because it runs for every pixel of every frame.
 */
export function drawRegion(dst: Px, dw: number, src: Px, sw: number, sx: number, sy: number, w: number, h: number, dx: number, dy: number, opacity: number): void {
  if (opacity <= 0 || w <= 0 || h <= 0) return;
  for (let row = 0; row < h; row++) {
    let si = ((sy + row) * sw + sx) * 4;
    let di = ((dy + row) * dw + dx) * 4;
    for (let col = 0; col < w; col++, si += 4, di += 4) {
      const sa = src[si + 3];
      const ba = dst[di + 3];
      if (ba === 0) {
        dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2];
        const t0 = sa * opacity + 0x80;
        dst[di + 3] = ((t0 >> 8) + t0) >> 8;
        continue;
      }
      if (sa === 0) continue;
      const t1 = sa * opacity + 0x80;
      const a = ((t1 >> 8) + t1) >> 8;
      const t2 = ba * a + 0x80;
      const ra = a + ba - (((t2 >> 8) + t2) >> 8);
      if (ra === 0) continue;
      const br = dst[di], bg = dst[di + 1], bb = dst[di + 2];
      dst[di] = br + Math.trunc(((src[si] - br) * a) / ra);
      dst[di + 1] = bg + Math.trunc(((src[si + 1] - bg) * a) / ra);
      dst[di + 2] = bb + Math.trunc(((src[si + 2] - bb) * a) / ra);
      dst[di + 3] = ra;
    }
  }
}

/** A rectangle; empty when w or h is 0. */
export interface Rect { x: number; y: number; w: number; h: number }

/** The part of a w by h image placed at (x, y) that lies on a dw by dh canvas. */
export function clipToCanvas(x: number, y: number, w: number, h: number, dw: number, dh: number): Rect {
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(dw, x + w), y1 = Math.min(dh, y + h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
}

/**
 * Draws an RGBA image (sw by sh) onto an RGBA canvas (dw by dh) with its top
 * left at (x, y), which may be negative or past the canvas, clipped to it,
 * at opacity 0 to 255.
 */
export function drawImage(dst: Px, dw: number, dh: number, src: Px, sw: number, sh: number, x: number, y: number, opacity: number): void {
  const r = clipToCanvas(x, y, sw, sh, dw, dh);
  drawRegion(dst, dw, src, sw, r.x - x, r.y - y, r.w, r.h, r.x, r.y, opacity);
}
