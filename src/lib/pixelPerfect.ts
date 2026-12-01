/**
 * ED-17, the pixel-perfect pencil (HQ 2026-11-30-130; DESIGN's words
 * 2026-11-30-131). Pure maths on a 1 px stroke's cells, no DOM; tested in
 * node by scripts/editor-pixel-perfect-test.mjs.
 *
 * Where three cells in a row make an L (the first and the last touch at a
 * corner, the middle touches each along a side), the middle one is the
 * doubled corner a freehand line leaves: it is taken out. A corner whose two
 * sides are both two pixels or longer is a deliberate corner: it is put back
 * as soon as the second side shows its second pixel. A corner with a side of
 * one pixel is a stair-step and stays out.
 */

import type { Cell } from './editorTools';

// ---- Words (drafts for HQ, C23; DESIGN 2026-11-30-131) ----
export const PIXEL_PERFECT_LABEL = 'Pixel-perfect';
export const PIXEL_PERFECT_HELP = 'Removes the doubled corner pixels from 1 px lines.';
export const PIXEL_PERFECT_HELP_WIDE = 'Works with a 1 px brush.';
export const PIXEL_PERFECT_TITLE = 'Pixel-perfect: no doubled corners on 1 px lines';

export interface PerfectStroke {
  /** The cells kept so far, as x, y pairs, in stroke order. */
  path: number[];
  /** The corner the last step took out, so the next cell can put it back
   *  when it shows the corner was meant. */
  held: Cell | null;
}

export interface PerfectStepResult {
  /** A cell taken out by this step, to go back to what the stroke found. */
  out: Cell | null;
  /** A cell put back by this step, to be painted again. */
  back: Cell | null;
}

export function startPerfectStroke(x: number, y: number): PerfectStroke {
  return { path: [x, y], held: null };
}

/** Add the next cell of the stroke. The same cell as the last adds nothing. */
export function perfectStep(s: PerfectStroke, x: number, y: number): PerfectStepResult {
  const p = s.path;
  const n = p.length >> 1;
  if (n > 0 && p[2 * n - 2] === x && p[2 * n - 1] === y) return { out: null, back: null };
  let back: Cell | null = null;
  const h = s.held;
  s.held = null;
  // The cell just after the corner the last step took out is the last one
  // kept; this one runs straight on from it, and the two before the corner
  // run straight into it: both sides are two pixels or longer, so the
  // corner was meant.
  if (h && n >= 3) {
    const [hx, hy] = h;
    const tx = p[2 * n - 2], ty = p[2 * n - 1];
    const ax = p[2 * n - 4], ay = p[2 * n - 3];
    const bx = p[2 * n - 6], by = p[2 * n - 5];
    if (x - tx === tx - hx && y - ty === ty - hy && hx - ax === ax - bx && hy - ay === ay - by) {
      p.splice(2 * n - 2, 0, hx, hy);
      back = [hx, hy];
    }
  }
  p.push(x, y);
  let out: Cell | null = null;
  const k = p.length >> 1;
  if (k >= 3) {
    const ax = p[2 * k - 6], ay = p[2 * k - 5];
    const bx = p[2 * k - 4], by = p[2 * k - 3];
    const cx = p[2 * k - 2], cy = p[2 * k - 1];
    if (
      Math.abs(ax - cx) === 1 && Math.abs(ay - cy) === 1
      && Math.abs(bx - ax) + Math.abs(by - ay) === 1
      && Math.abs(bx - cx) + Math.abs(by - cy) === 1
    ) {
      p.splice(2 * k - 4, 2);
      out = [bx, by];
      s.held = [bx, by];
    }
  }
  return { out, back };
}

/** Whether the stroke still keeps (x, y) anywhere along it. */
export function perfectKeeps(s: PerfectStroke, x: number, y: number): boolean {
  const p = s.path;
  for (let i = 0; i < p.length; i += 2) if (p[i] === x && p[i + 1] === y) return true;
  return false;
}

/** The cells a whole stroke keeps, in order: the stroke replayed. */
export function perfectCells(cells: Cell[]): Cell[] {
  if (cells.length === 0) return [];
  const s = startPerfectStroke(cells[0][0], cells[0][1]);
  for (let i = 1; i < cells.length; i++) perfectStep(s, cells[i][0], cells[i][1]);
  const out: Cell[] = [];
  for (let i = 0; i < s.path.length; i += 2) out.push([s.path[i], s.path[i + 1]]);
  return out;
}
