// The editor's Select tool (DESIGN's scope design/editor-select/scope.md,
// phase 1; HQ 2026-11-24-166 (a)): pick a piece of the picture, lift it,
// move, flip or turn it by quarter turns, then put it down.
//
// Pure functions on RGBA buffers and one-byte masks (1 = selected), so they
// are tested offline. The store (editorStore.ts) keeps the selection and the
// lifted piece; the editor body draws them.
//
// A lifted piece keeps its own pixels and mask, its size, and twice its
// centre (cx2, cy2). Its top-left is worked out from the centre, so a quarter
// turn and the opposite turn bring it back to the same place exactly, and
// four turns the same way do too, whatever its size.

/** The tool's three ways to pick (DESIGN's words: "Rectangle",
 *  "Free shape", "Same color"). */
export type SelectMode = 'rect' | 'free' | 'color';
export const SELECT_MODES: ReadonlyArray<{ id: SelectMode; label: string }> = [
  { id: 'rect', label: 'Rectangle' },
  { id: 'free', label: 'Free shape' },
  { id: 'color', label: 'Same color' },
];

/** How a new pick joins the selection: Shift adds, Alt takes away. */
export type CombineMode = 'replace' | 'add' | 'subtract';

/** The arrow keys move a selection 1 px, and 4 px with Shift. */
export const NUDGE = 1;
export const NUDGE_SHIFT = 4;

export const SELECT_LABEL = 'Select';
export const FLIP_H_LABEL = 'Flip horizontally';
export const FLIP_V_LABEL = 'Flip vertically';
export const TURN_LEFT_LABEL = 'Turn left';
export const TURN_RIGHT_LABEL = 'Turn right';
export const DELETE_LABEL = 'Delete';
export const CANCEL_LABEL = 'Cancel';
export const DONE_LABEL = 'Done';
export const CROP_WARNING = 'Parts outside the picture will be cut off.';

/** The status line after Done. */
export function movedLine(n: number): string {
  return `Moved ${n.toLocaleString('en-US')} ${n === 1 ? 'pixel' : 'pixels'}.`;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The cells of the rectangle with corners (x0, y0) and (x1, y1), both
 *  included, clipped to the picture. */
export function rectMask(W: number, H: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const mask = new Uint8Array(W * H);
  const left = Math.max(0, Math.min(x0, x1));
  const right = Math.min(W - 1, Math.max(x0, x1));
  const top = Math.max(0, Math.min(y0, y1));
  const bottom = Math.min(H - 1, Math.max(y0, y1));
  // A box wholly off the picture selects nothing (a negative end would make
  // fill count from the end of the array: AUDIT, editor-select r1, M1).
  if (right < left || bottom < top) return mask;
  for (let y = top; y <= bottom; y++) mask.fill(1, y * W + left, y * W + right + 1);
  return mask;
}

/** A free-shape point, in picture pixels, snapped to the nearest pixel
 *  corner. */
export function snapPoint(fx: number, fy: number): [number, number] {
  return [Math.round(fx), Math.round(fy)];
}

/** The cells whose centre is inside the closed shape through `points`
 *  (pixel corners; the last point joins the first), by the even-odd rule.
 *  A cell centre never lies on a horizontal edge, and one on a slanted edge
 *  is decided the same way every time (the half-open crossing test). Fewer
 *  than three distinct corners make no shape. */
export function polygonMask(W: number, H: number, points: ReadonlyArray<readonly [number, number]>): Uint8Array {
  const mask = new Uint8Array(W * H);
  const pts: Array<readonly [number, number]> = [];
  for (const p of points) {
    const last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
  }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < 3) return mask;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(H - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let y = yStart; y <= yEnd; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if ((yi > cy) !== (yj > cy)) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // Cells whose centre x + 0.5 lies in [xs[k], xs[k + 1]).
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(W - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      if (to >= from) mask.fill(1, y * W + from, y * W + to + 1);
    }
  }
  return mask;
}

/** A new pick joined to the current selection. Never changes either input. */
export function combineMasks(current: Uint8Array | null, pick: Uint8Array, mode: CombineMode): Uint8Array {
  if (mode === 'replace' || !current) return mode === 'subtract' ? new Uint8Array(pick.length) : new Uint8Array(pick);
  const out = new Uint8Array(current);
  for (let p = 0; p < out.length; p++) {
    if (mode === 'add') out[p] = out[p] || pick[p] ? 1 : 0;
    else out[p] = out[p] && !pick[p] ? 1 : 0;
  }
  return out;
}

export function maskCount(mask: Uint8Array): number {
  let n = 0;
  for (let p = 0; p < mask.length; p++) if (mask[p]) n++;
  return n;
}

/** The smallest box holding every selected cell, or null for none. */
export function maskBounds(mask: Uint8Array, W: number, H: number): Box | null {
  let left = W;
  let right = -1;
  let top = H;
  let bottom = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (!mask[row + x]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

export interface Piece {
  /** w * h * 4 bytes; see-through outside the piece's own mask. */
  pixels: Uint8ClampedArray;
  /** w * h; 1 where the piece has a cell. */
  mask: Uint8Array;
  w: number;
  h: number;
}

/** The selected cells, cut to their bounding box. Null for an empty mask. */
export function extractPiece(px: Uint8ClampedArray, W: number, H: number, mask: Uint8Array): (Piece & { x: number; y: number }) | null {
  const b = maskBounds(mask, W, H);
  if (!b) return null;
  const pixels = new Uint8ClampedArray(b.w * b.h * 4);
  const pmask = new Uint8Array(b.w * b.h);
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const p = (b.y + y) * W + b.x + x;
      if (!mask[p]) continue;
      const q = y * b.w + x;
      pmask[q] = 1;
      pixels.set(px.subarray(p * 4, p * 4 + 4), q * 4);
    }
  }
  return { pixels, mask: pmask, w: b.w, h: b.h, x: b.x, y: b.y };
}

/** A copy of the picture with the selected cells made see-through. */
export function clearMasked(px: Uint8ClampedArray, mask: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px);
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    if (!mask[p]) continue;
    out[i] = 0;
    out[i + 1] = 0;
    out[i + 2] = 0;
    out[i + 3] = 0;
  }
  return out;
}

/** How many of the piece's cells show something (alpha above 0). */
export function visibleCount(piece: Piece): number {
  let n = 0;
  for (let q = 0; q < piece.mask.length; q++) if (piece.mask[q] && piece.pixels[q * 4 + 3] > 0) n++;
  return n;
}

/** The piece mirrored left to right ('h') or top to bottom ('v'). */
export function flipPiece(piece: Piece, axis: 'h' | 'v'): Piece {
  const { w, h } = piece;
  const pixels = new Uint8ClampedArray(piece.pixels.length);
  const mask = new Uint8Array(piece.mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const src = y * w + x;
      const dst = axis === 'h' ? y * w + (w - 1 - x) : (h - 1 - y) * w + x;
      mask[dst] = piece.mask[src];
      pixels.set(piece.pixels.subarray(src * 4, src * 4 + 4), dst * 4);
    }
  }
  return { pixels, mask, w, h };
}

/** The piece turned a quarter turn: 'right' is clockwise. Exact: every
 *  pixel moves whole, and the width and height swap. */
export function turnPiece(piece: Piece, dir: 'left' | 'right'): Piece {
  const { w, h } = piece;
  const nw = h;
  const nh = w;
  const pixels = new Uint8ClampedArray(piece.pixels.length);
  const mask = new Uint8Array(piece.mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const src = y * w + x;
      // Clockwise: (x, y) goes to (h - 1 - y, x). Anticlockwise: to (y, w - 1 - x).
      const nx = dir === 'right' ? h - 1 - y : y;
      const ny = dir === 'right' ? x : w - 1 - x;
      const dst = ny * nw + nx;
      mask[dst] = piece.mask[src];
      pixels.set(piece.pixels.subarray(src * 4, src * 4 + 4), dst * 4);
    }
  }
  return { pixels, mask, w: nw, h: nh };
}

/** The piece's top-left from twice its centre. */
export function piecePosition(cx2: number, cy2: number, w: number, h: number): { x: number; y: number } {
  return { x: Math.floor((cx2 - w) / 2), y: Math.floor((cy2 - h) / 2) };
}

/** A top-left kept so at least one column (or row) of the piece's box stays
 *  over the picture: `size` is the piece's width (or height), `N` the
 *  picture's. */
export function clampOffset(v: number, size: number, N: number): number {
  return Math.max(1 - size, Math.min(N - 1, v));
}

/** Puts the piece down at (x, y) on `dst` (in place). A see-through piece
 *  pixel leaves what is under it; an opaque one replaces it; a partly
 *  see-through one is laid over it. Cells off the picture are dropped.
 *  Returns how many piece cells landed on the picture, how many of those
 *  show something, and how many cells fell off it. */
export function placePiece(
  dst: Uint8ClampedArray,
  W: number,
  H: number,
  piece: Piece,
  x: number,
  y: number,
): { inside: number; shown: number; outside: number } {
  let inside = 0;
  let shown = 0;
  let outside = 0;
  const { w, h } = piece;
  for (let py = 0; py < h; py++) {
    const ty = y + py;
    for (let px0 = 0; px0 < w; px0++) {
      const q = py * w + px0;
      if (!piece.mask[q]) continue;
      const tx = x + px0;
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) {
        outside++;
        continue;
      }
      inside++;
      const s = q * 4;
      const sa = piece.pixels[s + 3];
      if (sa === 0) continue;
      shown++;
      const d = (ty * W + tx) * 4;
      const da = dst[d + 3];
      if (sa === 255 || da === 0) {
        dst[d] = piece.pixels[s];
        dst[d + 1] = piece.pixels[s + 1];
        dst[d + 2] = piece.pixels[s + 2];
        dst[d + 3] = sa;
        continue;
      }
      // Over: alpha out = sa + da (1 - sa), colours weighted the same way.
      const a = sa / 255;
      const b = (da / 255) * (1 - a);
      const out = a + b;
      dst[d] = Math.round((piece.pixels[s] * a + dst[d] * b) / out);
      dst[d + 1] = Math.round((piece.pixels[s + 1] * a + dst[d + 1] * b) / out);
      dst[d + 2] = Math.round((piece.pixels[s + 2] * a + dst[d + 2] * b) / out);
      dst[d + 3] = Math.round(out * 255);
    }
  }
  return { inside, shown, outside };
}

/** How many of the piece's cells would fall off the picture at (x, y). */
export function cellsOutside(W: number, H: number, piece: Pick<Piece, 'mask' | 'w' | 'h'>, x: number, y: number): number {
  let n = 0;
  for (let py = 0; py < piece.h; py++) {
    const ty = y + py;
    for (let px0 = 0; px0 < piece.w; px0++) {
      if (!piece.mask[py * piece.w + px0]) continue;
      const tx = x + px0;
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) n++;
    }
  }
  return n;
}

/** The part of a box that lies on the picture, or null. */
export function clipBox(b: Box, W: number, H: number): Box | null {
  const left = Math.max(0, b.x);
  const top = Math.max(0, b.y);
  const right = Math.min(W, b.x + b.w);
  const bottom = Math.min(H, b.y + b.h);
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

/** The smallest box holding both (either may be null). */
export function unionBox(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** The piece's cells that sit on the picture at (x, y), as a picture-sized
 *  mask (what the selection shows while the piece is lifted). */
export function placedMask(W: number, H: number, piece: Pick<Piece, 'mask' | 'w' | 'h'>, x: number, y: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let py = 0; py < piece.h; py++) {
    const ty = y + py;
    if (ty < 0 || ty >= H) continue;
    for (let px0 = 0; px0 < piece.w; px0++) {
      const tx = x + px0;
      if (tx < 0 || tx >= W || !piece.mask[py * piece.w + px0]) continue;
      out[ty * W + tx] = 1;
    }
  }
  return out;
}

/** The selection's outline as an SVG path: every edge between a selected
 *  cell and one that is not (or the picture's edge), joined into runs, in
 *  CSS px at `scale` px per picture pixel. */
export function outlinePath(mask: Uint8Array, W: number, H: number, scale: number): string {
  const parts: string[] = [];
  const s = (v: number) => +(v * scale).toFixed(2);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  // Horizontal edges: above row y (between y - 1 and y), for y = 0..H.
  for (let y = 0; y <= H; y++) {
    let run = -1;
    for (let x = 0; x <= W; x++) {
      const edge = x < W && on(x, y) !== on(x, y - 1);
      if (edge && run < 0) run = x;
      if (!edge && run >= 0) {
        parts.push(`M${s(run)} ${s(y)}H${s(x)}`);
        run = -1;
      }
    }
  }
  // Vertical edges: left of column x, for x = 0..W.
  for (let x = 0; x <= W; x++) {
    let run = -1;
    for (let y = 0; y <= H; y++) {
      const edge = y < H && on(x, y) !== on(x - 1, y);
      if (edge && run < 0) run = y;
      if (!edge && run >= 0) {
        parts.push(`M${s(x)} ${s(run)}V${s(y)}`);
        run = -1;
      }
    }
  }
  return parts.join('');
}

/** True when the two buffers hold the same bytes. */
export function sameBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
