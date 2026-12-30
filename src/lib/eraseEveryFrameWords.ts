// "Erase area" on every frame: its words (DESIGN design/point-to-clean.md
// and 2026-12-27-093, drafts until HQ approves them), and what the strip and
// the live count read from a plan.

import type { EveryFramePlan } from '@/lib/eraseEveryFrame';
import { frameListWords } from '@/lib/resultCheckCard';

export type EveryTileState = 'marked' | 'skipped' | 'empty' | 'left-out' | 'plain';

const pixelsWord = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'pixel' : 'pixels'}`;
const framesWord = (n: number) => `${n} ${n === 1 ? 'frame' : 'frames'}`;
const SKIP_TAIL = 'where that spot is part of something else.';

export const EVERY_FRAME_WORDS = {
  thisFrame: 'This frame',
  everyFrame: 'Every frame',
  /** The strip's name for a screen reader. */
  strip: 'Frames',
  /** Under the choice while a run is marked; left out frames are in
   *  neither number. */
  /** `whole`: how many of the frames that change lose everything drawn
   *  there on the layer (DESIGN -100 when all of them, -015 when some). */
  count: (erases: number, skips: number, whole = 0) => {
    const all = erases > 0 && whole >= erases;
    const head = all ? `Erases everything on this layer in ${framesWord(erases)}` : `Erases on ${framesWord(erases)}`;
    const line = skips > 0 ? `${head}, skips ${skips}.` : `${head}.`;
    return !all && whole > 0 ? `${line} Everything on this layer goes in ${whole} of them.` : line;
  },
  /** The first tap on a phone with Every frame on: the count line above it
   *  already says where (DESIGN 2026-12-27-100). This frame keeps
   *  "Tap again to erase 16 pixels." */
  tapAgain: 'Tap again to erase.',
  /** After the click. Frames with nothing at that spot get no word; another
   *  color and something bigger share one sentence. `skipped` from 1. */
  after: (pixels: number, frames: number, skipped: readonly number[]) => {
    const head = `Erased ${pixelsWord(pixels)} on ${framesWord(frames)}.`;
    if (skipped.length === 0) return head;
    const list = frameListWords(skipped);
    return `${head} Skipped ${list}, ${SKIP_TAIL}`;
  },
  nothing: 'Nothing at that spot to erase.',
  tile: {
    marked: (n: number) => `Frame ${n}, will be erased`,
    skipped: (n: number) => `Frame ${n}, skipped: part of something else`,
    empty: (n: number) => `Frame ${n}, nothing at that spot`,
    leftOut: (n: number) => `Frame ${n}, left out`,
    plain: (n: number) => `Frame ${n}`,
  },
  /** The frames a plan erases, and the frames it skips (another color or
   *  something bigger), from 1. */
  tally: (plan: EveryFramePlan): { erases: number; skips: number[] } => ({
    erases: plan.total.frames,
    skips: plan.frames.flatMap((f, i) => (f.skip === 'color' || f.skip === 'bigger' ? [i + 1] : [])),
  }),
  /** A tile's state under a plan: plain when nothing is marked. */
  tileState: (plan: EveryFramePlan | null, i: number): EveryTileState => {
    const f = plan?.frames[i];
    if (f?.leftOut) return 'left-out';
    if (!plan || plan.picked.count === 0 || !f) return 'plain';
    if (f.count > 0) return 'marked';
    if (f.skip === 'color' || f.skip === 'bigger') return 'skipped';
    return 'empty';
  },
} as const;
