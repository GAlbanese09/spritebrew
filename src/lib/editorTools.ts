/**
 * The editor tools batch (DESIGN's spec design/tickets/editor-tools-batch.md,
 * part A): Fill, Line, Rectangle and Mirror drawing. Pure maths on RGBA
 * buffers, no DOM; tested in node by scripts/editor-tools-batch-test.mjs.
 */

export type Cell = [number, number];
export interface ToolBox { x: number; y: number; w: number; h: number }

// ---- Words (drafts for HQ, C23; the spec's B5 and A1 to A4) ----
export const FILL_LABEL = 'Fill';
export const LINE_LABEL = 'Line';
export const RECT_LABEL = 'Rectangle';
export const MIRROR_LABEL = 'Mirror';
export const DIAGONALS_LABEL = 'Diagonals too';
export const TOLERANCE_LABEL = 'Tolerance';
export const EXACT_LABEL = 'Exact';
export const FILLED_LABEL = 'Filled';
export const MIRROR_HORIZONTAL_LABEL = 'Top and bottom too';
export const MIRROR_HINT = 'Mirrors across the whole image.';

// ---- Fill (A1) ----
/** The tolerance's range, and "Exact" (0) by default. */
export const FILL_TOLERANCE_MAX = 64;
export const FILL_TOLERANCE_DEFAULT = 0;

export interface FillOptions {
  /** 0 to FILL_TOLERANCE_MAX: how far each channel, alpha included, may differ from the clicked pixel. */
  tolerance: number;
  /** Eight-way ("Diagonals too") instead of four-way. */
  diagonals: boolean;
}

/**
 * The cells a Fill at (x, y) takes: the area connected to it (four-way, or
 * eight-way with diagonals) whose colour is within the tolerance of the
 * clicked pixel's in every channel, alpha included. Each pixel is compared
 * with the clicked one, never with its neighbour, so a soft ramp does not
 * creep. Every fully transparent pixel counts as one colour, (0, 0, 0, 0),
 * whatever RGB it carries. A scanline fill: no recursion, quick at 1024 px.
 */
export function fillMask(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  x: number,
  y: number,
  opts: FillOptions,
): { mask: Uint8Array; count: number } {
  const N = W * H;
  const mask = new Uint8Array(N);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H || px.length < N * 4) {
    return { mask, count: 0 };
  }
  const t = Math.max(0, Math.min(FILL_TOLERANCE_MAX, Math.round(opts.tolerance || 0)));
  const s = (y * W + x) * 4;
  const sa = px[s + 3];
  const sr = sa === 0 ? 0 : px[s];
  const sg = sa === 0 ? 0 : px[s + 1];
  const sb = sa === 0 ? 0 : px[s + 2];
  const match = (p: number) => {
    const i = p * 4;
    const a = px[i + 3];
    const r = a === 0 ? 0 : px[i];
    const g = a === 0 ? 0 : px[i + 1];
    const b = a === 0 ? 0 : px[i + 2];
    return Math.abs(r - sr) <= t && Math.abs(g - sg) <= t && Math.abs(b - sb) <= t && Math.abs(a - sa) <= t;
  };
  const stack: number[] = [x, y];
  let count = 0;
  while (stack.length > 0) {
    const cy = stack.pop()!;
    const cx = stack.pop()!;
    const row = cy * W;
    if (mask[row + cx] || !match(row + cx)) continue;
    let l = cx;
    while (l > 0 && !mask[row + l - 1] && match(row + l - 1)) l--;
    let r = cx;
    while (r < W - 1 && !mask[row + r + 1] && match(row + r + 1)) r++;
    for (let i = l; i <= r; i++) mask[row + i] = 1;
    count += r - l + 1;
    const lo = opts.diagonals ? Math.max(0, l - 1) : l;
    const hi = opts.diagonals ? Math.min(W - 1, r + 1) : r;
    for (const ny of [cy - 1, cy + 1]) {
      if (ny < 0 || ny >= H) continue;
      const nrow = ny * W;
      let inRun = false;
      for (let i = lo; i <= hi; i++) {
        const ok = !mask[nrow + i] && match(nrow + i);
        if (ok && !inRun) stack.push(i, ny);
        inRun = ok;
      }
    }
  }
  return { mask, count };
}

/**
 * A Fill at (x, y) with `rgba`: a new buffer, how many pixels changed and
 * where, or null when nothing would change (then no undo step).
 */
export function fillPixels(
  px: Uint8ClampedArray,
  W: number,
  H: number,
  x: number,
  y: number,
  rgba: readonly [number, number, number, number] | readonly number[],
  opts: FillOptions,
): { next: Uint8ClampedArray; changed: number; box: ToolBox } | null {
  const { mask, count } = fillMask(px, W, H, x, y, opts);
  if (count === 0) return null;
  const next = new Uint8ClampedArray(px);
  let changed = 0;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let p = 0; p < W * H; p++) {
    if (!mask[p]) continue;
    const i = p * 4;
    if (next[i] === rgba[0] && next[i + 1] === rgba[1] && next[i + 2] === rgba[2] && next[i + 3] === rgba[3]) continue;
    next[i] = rgba[0];
    next[i + 1] = rgba[1];
    next[i + 2] = rgba[2];
    next[i + 3] = rgba[3];
    changed++;
    const cx = p % W;
    const cy = (p - cx) / W;
    if (cx < x0) x0 = cx;
    if (cx > x1) x1 = cx;
    if (cy < y0) y0 = cy;
    if (cy > y1) y1 = cy;
  }
  if (changed === 0) return null;
  return { next, changed, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

// ---- Line and Rectangle (A3) ----
/** The cells of a line from (x0, y0) to (x1, y1), both ends included (Bresenham: no doubled corners). */
export function linePoints(x0: number, y0: number, x1: number, y1: number): Cell[] {
  const out: Cell[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0;
  let cy = y0;
  for (;;) {
    out.push([cx, cy]);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
  return out;
}

/**
 * Shift on a line: hold it to 0, 90 or 45 degrees, or the 2:1 and 1:2
 * diagonals, whichever is nearest, with its end on a whole run (no
 * one-pixel tail): a 2:1 or 1:2 line is k runs of two. Returns the new end.
 */
export function snapLine(x0: number, y0: number, x1: number, y1: number): Cell {
  const dx = x1 - x0;
  const dy = y1 - y0;
  if (dx === 0 && dy === 0) return [x1, y1];
  const sx = dx < 0 ? -1 : 1;
  const sy = dy < 0 ? -1 : 1;
  const dirs: Cell[] = [[sx, 0], [0, sy], [sx, sy], [2 * sx, sy], [sx, 2 * sy]];
  const len = Math.hypot(dx, dy);
  let best = dirs[0];
  let bestCos = -2;
  for (const d of dirs) {
    const cos = (dx * d[0] + dy * d[1]) / (len * Math.hypot(d[0], d[1]));
    if (cos > bestCos + 1e-9) { bestCos = cos; best = d; }
  }
  const k = Math.max(0, Math.round((dx * best[0] + dy * best[1]) / (best[0] * best[0] + best[1] * best[1])));
  if (k === 0) return [x0, y0];
  // A 2:1 or 1:2 step ends one short on each axis, so the line is k whole
  // runs of two with no one-pixel tail (AUDIT tools r1 M1). Bresenham draws
  // it as exactly those runs.
  if (Math.abs(best[0]) !== Math.abs(best[1]) && best[0] !== 0 && best[1] !== 0) {
    return [x0 + k * best[0] - sx, y0 + k * best[1] - sy];
  }
  return [x0 + k * best[0], y0 + k * best[1]];
}

/** Shift on a rectangle: keep it square, on the longer side. Returns the new corner. */
export function snapSquare(x0: number, y0: number, x1: number, y1: number): Cell {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return [x0 + (dx < 0 ? -1 : 1) * side, y0 + (dy < 0 ? -1 : 1) * side];
}

/** The cells of a rectangle with corners (x0, y0) and (x1, y1), either way round: its outline, or all of it. */
export function rectPoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Cell[] {
  const l = Math.min(x0, x1), r = Math.max(x0, x1);
  const t = Math.min(y0, y1), b = Math.max(y0, y1);
  const out: Cell[] = [];
  for (let y = t; y <= b; y++) {
    for (let x = l; x <= r; x++) {
      if (filled || y === t || y === b || x === l || x === r) out.push([x, y]);
    }
  }
  return out;
}

/** "{w} by {h}" for the rectangle's readout, and the line's length in pixels. */
export function rectReadout(x0: number, y0: number, x1: number, y1: number): string {
  return `${Math.abs(x1 - x0) + 1} by ${Math.abs(y1 - y0) + 1}`;
}
export function lineReadout(x0: number, y0: number, x1: number, y1: number): string {
  const n = linePoints(x0, y0, x1, y1).length;
  return `${n} px`;
}

// ---- Mirror drawing (A4) ----
/**
 * A cell and its partners: across the vertical axis at the image's centre
 * (through the middle column on an odd width, between the two middle columns
 * on an even one), and with `horizontal` across the horizontal axis too. The
 * cell comes first; a cell on an axis is its own partner and is listed once.
 */
export function mirrorPartners(x: number, y: number, W: number, H: number, horizontal: boolean): Cell[] {
  const mx = W - 1 - x;
  const my = H - 1 - y;
  const all: Cell[] = horizontal ? [[x, y], [mx, y], [x, my], [mx, my]] : [[x, y], [mx, y]];
  const seen = new Set<number>();
  const out: Cell[] = [];
  for (const c of all) {
    const k = c[1] * W + c[0];
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

/**
 * Mirror what changed: every pixel that differs between `before` and
 * `after` (inside `box` when given) is written to its partners, so what is
 * mirrored is the set of pixels a stroke changed, not the pointer (brush
 * stamps of even size are off-centre). Returns the buffer with the partners
 * written (`after` itself when nothing changed) and the box of every pixel
 * changed, partners included.
 */
export function mirrorChanges(
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  W: number,
  H: number,
  horizontal: boolean,
  box?: ToolBox | null,
): { next: Uint8ClampedArray; box: ToolBox | null } {
  const bx0 = box ? Math.max(0, box.x) : 0;
  const by0 = box ? Math.max(0, box.y) : 0;
  const bx1 = box ? Math.min(W - 1, box.x + box.w - 1) : W - 1;
  const by1 = box ? Math.min(H - 1, box.y + box.h - 1) : H - 1;
  const changed: number[] = [];
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const i = (y * W + x) * 4;
      if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2] || before[i + 3] !== after[i + 3]) {
        changed.push(x, y);
      }
    }
  }
  if (changed.length === 0) return { next: after, box: null };
  const next = new Uint8ClampedArray(after);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let k = 0; k < changed.length; k += 2) {
    const cx = changed[k];
    const cy = changed[k + 1];
    const src = (cy * W + cx) * 4;
    for (const [px, py] of mirrorPartners(cx, cy, W, H, horizontal)) {
      const dst = (py * W + px) * 4;
      next[dst] = after[src];
      next[dst + 1] = after[src + 1];
      next[dst + 2] = after[src + 2];
      next[dst + 3] = after[src + 3];
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
    }
  }
  return { next, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

/** The smallest box holding both (either may be null). */
export function joinBoxes(a: ToolBox | null, b: ToolBox | null): ToolBox | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
