/**
 * What Clean left and marked, drawn on the screen (DESIGN's ticket
 * leftover-on-open, draft 6, section 8): a dashed amber outline round each
 * connected run of marked pixels, over a 1 px dark edge, in screen px, the
 * box round a run never under 6 screen px across. And Show marks' solid
 * layer for what Clean takes, white included (section 7). Pure.
 */
import { SETTLE_ASK } from './leftoverSettle';
import { leftoverOverlay, type LeftoverScan } from './editorLeftover';
import { OVERLAY_CLEAR } from './residueCleanup';
import { outlinePath } from './editorSelection';

/** The accent amber of the marks, and their dashes: 2 screen px on, 2 off. */
export const MARK_AMBER = '#d4871c';
export const MARK_DASH = '2 2';
/** The dark edge under the amber, so it shows on white and on pale art. */
export const MARK_EDGE = 'rgba(0,0,0,0.85)';
/** The smallest box round a run, in screen px, at any zoom. */
export const MARK_MIN_BOX = 6;

function rgbaAt(px: Uint8ClampedArray, p: number): number {
  return ((px[p * 4] << 24) | (px[p * 4 + 1] << 16) | (px[p * 4 + 2] << 8) | px[p * 4 + 3]) >>> 0;
}

/** The marked pixels that still hold the color each had when marked, and
 *  are not see-through: a pixel drawn over since is the person's. */
export function marksStillHeld(px: Uint8ClampedArray, idx: Int32Array, rgba: Uint32Array): Int32Array {
  const keep: number[] = [];
  for (let k = 0; k < idx.length; k++) {
    const p = idx[k];
    if (p * 4 + 3 < px.length && px[p * 4 + 3] !== 0 && rgbaAt(px, p) === rgba[k]) keep.push(p);
  }
  return Int32Array.from(keep);
}

export interface MarksDrawing {
  /** The outline of every run big enough on the screen, as one SVG path. */
  path: string;
  /** A box for each run too small on the screen, centred on it. */
  boxes: { x: number; y: number; w: number; h: number }[];
  /** How many runs. */
  runs: number;
}

/**
 * The dashed marks for `idx` at `zoom` screen px per picture pixel: the runs
 * (pixels touching side by side or corner to corner) whose box is at least
 * MARK_MIN_BOX across both ways are outlined along their own edge; a smaller
 * run gets a box of at least that size round it, so a one-pixel speck stays
 * findable when zoomed out.
 */
export function marksDrawing(idx: Int32Array, W: number, H: number, zoom: number): MarksDrawing {
  const N = W * H;
  const on = new Uint8Array(N);
  for (const p of idx) if (p >= 0 && p < N) on[p] = 1;
  const seen = new Uint8Array(N);
  const big = new Uint8Array(N);
  const boxes: MarksDrawing['boxes'] = [];
  let runs = 0;
  const stack: number[] = [];
  for (const start of idx) {
    if (start < 0 || start >= N || seen[start]) continue;
    runs++;
    const cells: number[] = [];
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const p = stack.pop() as number;
      cells.push(p);
      const x = p % W, y = (p - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx;
        if (on[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    const w = (x1 - x0 + 1) * zoom, h = (y1 - y0 + 1) * zoom;
    if (w >= MARK_MIN_BOX && h >= MARK_MIN_BOX) {
      for (const p of cells) big[p] = 1;
    } else {
      const bw = Math.max(w, MARK_MIN_BOX), bh = Math.max(h, MARK_MIN_BOX);
      boxes.push({ x: x0 * zoom + w / 2 - bw / 2, y: y0 * zoom + h / 2 - bh / 2, w: bw, h: bh });
    }
  }
  return { path: runs > boxes.length ? outlinePath(big, W, H, zoom) : '', boxes, runs };
}

/**
 * Show marks' solid layer, in picture pixels: what Clean takes in the frame
 * showing, as the leftover marks have always looked (cleared, recolored,
 * cyan), and white it takes in the cleared color. What it marks is drawn
 * apart, dashed, so it is left out here.
 */
export function cleanOverlay(width: number, height: number, scan: LeftoverScan | null, white: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const N = width * height;
  const out = scan && scan.width === width && scan.height === height ? leftoverOverlay(scan) : new Uint8ClampedArray(N * 4);
  for (let p = 0; p < N; p++) {
    if (scan && scan.kinds[p] === SETTLE_ASK) out[p * 4 + 3] = 0;
    if (white[p] === 1 && out[p * 4 + 3] === 0) {
      out[p * 4] = OVERLAY_CLEAR[0];
      out[p * 4 + 1] = OVERLAY_CLEAR[1];
      out[p * 4 + 2] = OVERLAY_CLEAR[2];
      out[p * 4 + 3] = 255;
    }
  }
  return out;
}
