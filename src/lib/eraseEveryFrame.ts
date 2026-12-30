// "Erase area" on every frame (DESIGN design/point-to-clean.md, HQ
// 2026-12-27-057): the person points at a patch on the frame showing, and
// the same spot goes on every frame where it is the same kind of thing.
//
// The rule, per other frame, at the same spot:
//   - the spot is drawn there ("empty" otherwise: the patch is gone or moved);
//   - its color is within the tolerance of the picked color ("color"
//     otherwise: the spot is some other art);
//   - its run (Erase area's own: connected, within the tolerance of that
//     spot's color) is no more than twice the picked run, and not the whole
//     figure ("bigger" otherwise). That keeps a beard safe: on a frame where
//     the spot falls inside the beard, the run is far bigger. Where the
//     picked run is itself everything drawn on the frame showing (a patch
//     alone on its layer), the other frames are not held to the whole-figure
//     test either, as the frame showing never is (REV 2026-12-27-097
//     REV-EF-M1).
// The frame showing is erased as Erase area erases it today. Frames the
// person leaves out are not touched.
// Pure: no DOM, no store. The editor's store commits the result as one
// Undo step.

import { eraseRegion, floodRegion } from '@/lib/outlineClean';

export type EveryFrameSkip = 'empty' | 'color' | 'bigger';

export interface EveryFrameEntry {
  /** The pixels that go on this frame, or null when none do. */
  mask: Uint8Array | null;
  /** How many. */
  count: number;
  /** Why this frame keeps its spot, or null when it is erased (or left out). */
  skip: EveryFrameSkip | null;
  /** The person left this frame out. */
  leftOut: boolean;
}

export interface EveryFramePlan {
  /** The run under the pointer on the frame showing. */
  picked: { count: number };
  /** One entry per frame, in order. */
  frames: EveryFrameEntry[];
  /** The frames that change, and the pixels that go. */
  total: { frames: number; pixels: number };
  /** On every frame that changes, the run is everything drawn there on the
   *  layer: the count line says so (DESIGN 2026-12-27-100). */
  everything: boolean;
  /** How many of the frames that change lose everything drawn there on the
   *  layer: the count line names it when it is some of them (DESIGN
   *  2026-12-29-015, AUDIT ER2-L1). */
  whole: number;
}

const none = (skip: EveryFrameSkip | null, leftOut = false): EveryFrameEntry => ({ mask: null, count: 0, skip, leftOut });

function opaqueCount(px: Uint8ClampedArray | Uint8Array): number {
  let n = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 0) n++;
  return n;
}

/**
 * What "Every frame" would erase, pointed at (x, y) on frame `active`.
 * `frames` are the layer's pixels per frame (RGBA, `width` x `height`);
 * `leftOut` holds the indexes the person left out.
 */
export function planEveryFrame(
  frames: readonly (Uint8ClampedArray | Uint8Array)[],
  width: number,
  height: number,
  active: number,
  x: number,
  y: number,
  tolerance: number,
  leftOut: ReadonlySet<number> = new Set()
): EveryFramePlan {
  const size = width * height * 4;
  const empty = (): EveryFramePlan => ({ picked: { count: 0 }, frames: frames.map(() => none(null)), total: { frames: 0, pixels: 0 }, everything: false, whole: 0 });
  const shown = frames[active];
  if (!shown || shown.length !== size) return empty();
  const picked = floodRegion(shown, width, height, x, y, tolerance);
  if (picked.count === 0) return empty();
  const s = (y * width + x) * 4;
  const color = [shown[s], shown[s + 1], shown[s + 2]];
  const t = Math.max(0, Math.min(255, Math.round(tolerance)));
  const alone = picked.count >= opaqueCount(shown);
  // Whether each frame's run is everything drawn there; only a plan whose
  // picked run is everything can mark such a frame.
  let everything = true;
  let whole = 0;
  const out = frames.map((px, i): EveryFrameEntry => {
    if (leftOut.has(i)) return none(null, true);
    if (i === active) {
      everything &&= alone;
      if (alone) whole++;
      return { mask: picked.mask, count: picked.count, skip: null, leftOut: false };
    }
    if (!px || px.length !== size || px[s + 3] === 0) return none('empty');
    if (Math.abs(px[s] - color[0]) > t || Math.abs(px[s + 1] - color[1]) > t || Math.abs(px[s + 2] - color[2]) > t) return none('color');
    const run = floodRegion(px, width, height, x, y, tolerance);
    if (run.count === 0) return none('empty');
    if (run.count > 2 * picked.count || (!alone && run.count >= opaqueCount(px))) return none('bigger');
    const all = alone && run.count >= opaqueCount(px);
    everything &&= all;
    if (all) whole++;
    return { mask: run.mask, count: run.count, skip: null, leftOut: false };
  });
  const changed = out.filter((f) => f.count > 0);
  return { picked: { count: picked.count }, frames: out, total: { frames: changed.length, pixels: changed.reduce((n, f) => n + f.count, 0) }, everything: everything && changed.length > 0, whole };
}

/** The frames after the plan: copies, with each marked run see-through. A
 *  frame with nothing to erase is the same array, unchanged. */
export function applyEveryFrame<T extends Uint8ClampedArray | Uint8Array>(frames: readonly T[], plan: EveryFramePlan): T[] {
  return frames.map((px, i) => {
    const f = plan.frames[i];
    if (!f || !f.mask || f.count === 0) return px;
    const next = px.slice() as T;
    eraseRegion(next, f.mask);
    return next;
  });
}

/** Erase area's touch press (AUDIT 2026-12-28-002; EFL-L1): a press inside
 *  the mark is the confirm and erases; on a locked, hidden or reference
 *  layer (`blocked` is its line) the first press says why at once, with no
 *  mark and no "Tap again"; anything else marks the run. */
export function touchErasePress(o: { inMark: boolean; blocked: string | null }): 'erase' | 'blocked' | 'mark' {
  if (o.inMark) return 'erase';
  if (o.blocked) return 'blocked';
  return 'mark';
}
