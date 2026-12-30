// The result check (design/tickets/result-check.md, draft 2; HQ 2026-12-23-015,
// -018, -022, -034; HQ 2026-12-27-018): checks on the frames of an Animate My
// Character result.
//   Leftover background, the card's first check (HQ 2026-12-27-018): the
//   fill's pink-magenta left around the figure (the Animate fill is #ff00ff):
//   fringes, halos, sparks, in colors the start does not have. A pale half
//   (white patches) was tried and came out: on AUDIT's blind set it marked a
//   character's own white beard and dust, and Clean cut into them (AUDIT
//   2026-12-27-028 M1, by HQ 2026-12-27-023's rule).
//   The look checks (HQ 2026-12-29-404, -407): a color that vanishes or
//   appears, drift, one odd frame, the frames against each other; in the
//   section at the end.
//   Check 2, the character changed: a frame that no longer looks like the
//   start. Kept for the full sheet check; the card does not show it (HQ
//   2026-12-27-018 item 2: it never fired on the ten runs).
// Pure: no import but leftoverSettle (pure too, and the editor's Clean's
// answer as well), no DOM, no network, and none of the card's types, so the
// full sheet check (BUILD-2, after L4) can reuse it. It works on sheet frames,
// in sheet order; the card turns them into places in its strip.
//
// The leftover thresholds were set on PILOT's ten Custom Action runs (Dec 27);
// on AUDIT's sealed blind set (2026-12-27-028) the fill's pink was right on 21
// frames, wrong on none, missed none. The rule before them (something added:
// far colors, over-full shades, an area outside the start's box) marked a cape
// redrawn in one red, nine wrong frames in ten runs, and is gone. A missed
// flag costs nothing new; a wrong one costs good frames and trust, so when
// unsure it says nothing.
//
// Check 2 (unchanged): a frame far from the reference (few near pixels, a far
// mix of shades, or over 2.5 times the size) is "the character changed" only
// if it has lost the character's own shades (it holds under 60% of them, each
// counted up to its share of the character's size), and only in runs of two
// or more frames. The size compared with is the larger of the start's figure
// and the frames' median (HQ -034). A reference with more than 1024 colors, or
// frames with more than 16384 together, are not pixel art, and nothing is said.
//
// Known limits:
//   - leftover background is not looked for without a start, nor on Attack or
//     Destroy (the card passes checkLeftover: false): a slash arc or a
//     Destroy's pieces can sit on the outside like leftover background;
//   - white or pale leftover is not looked for (see above), nor a pink within
//     48 of one of the start's own colors (a character with a hot pink scarf
//     keeps the pink near it), nor anything added that is not background (a
//     second sword, a glow in the character's colors);
//   - on an opaque sheet, a pink between a start color and the background
//     reads as the figure's edge mixing into it (as a fade does), so it is
//     not counted; our renders come with a clear background.

import { applySettledSteps, settleSteps, SETTLE_ASK, type PocketSign } from './leftoverSettle';

/** An RGBA picture, straight (not premultiplied) alpha, as a canvas gives it. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface ResultCheckInput {
  /** The result's frames, in sheet order, all the same size. */
  frames: readonly RgbaImage[];
  /** The character the animation was made from, when known. */
  start?: RgbaImage | null;
  /** An opaque background color left in the frames, if any; transparent
   *  pixels are background anyway. */
  background?: readonly [number, number, number] | null;
  /** The leftover background check; off on Attack and Destroy results, and
   *  without a start. Default on. */
  checkLeftover?: boolean;
  /** The delivered sheet's frames, when the frames checked are a later
   *  picture (an editor save, a hand-on). A pink pixel then counts as
   *  leftover only where the delivered frame has the fill's pink too, so
   *  pink a person draws is never leftover (REV 2026-12-27-047 LO6-L1). A
   *  delivered frame of another size is not used. */
  delivered?: readonly RgbaImage[];
  /** Image pixels per art pixel (keyResidue's sheetArtPixel), for the
   *  clean's sizes, as the editor counts them; 1 when not given. */
  artPixel?: number;
}

export interface ResultCheckResult {
  /** Sheet frames (0-based) with leftover background. */
  leftover: number[];
  /** Sheet frames (0-based) flagged by check 2. */
  changed: number[];
  /** What the frames were compared with. */
  reference: 'start' | 'start-colors' | 'frame-1' | 'none';
  /** Each frame's measures, for tuning and for the full sheet check. */
  measures: FrameMeasures[];
}

/** One frame's measures, against the reference. */
export interface FrameMeasures {
  /** Figure pixels. */
  count: number;
  /** The figure's size against the reference's (1 is the same). */
  size: number;
  /** Share of figure pixels near a reference color (0 to 1). */
  nearShare: number;
  /** How far the mix of shades is from the reference's (0 to 1). */
  mix: number;
  /** Pixels in the fill's pink-magenta, far from every start color. */
  fill: number;
  /** The part of the character's own shades the frame holds (0 to 1). */
  kept: number;
  /** Whether that is enough to call it the same character. */
  shadesKept: boolean;
}

export const THRESHOLDS = {
  /** RGB distance under which two colors are "near" (ticket: 48). */
  near: 48,
  /** A pixel is part of the figure from this alpha up. */
  figureAlpha: 128,
  /** Within this RGB distance of `background`, a pixel is background. */
  backgroundNear: 24,
  /** Leftover: a pixel is the fill's pink-magenta when red and blue each top green by this... */
  fillOver: 60,
  /** ...and red and blue differ by at most this. */
  fillRedBlue: 90,
  /** Leftover: a frame is marked at this many fill pixels far from every start color... */
  fillMinPixels: 60,
  /** ...or this share of the figure, if more. */
  fillShare: 0.004,
  /** Check 2: flagged when fewer than this share of a frame's figure is near a start color. */
  changedNearShare: 0.5,
  /** Check 2: flagged when the figure is over this many times the start's. */
  growMax: 2.5,
  /** Check 2: never flagged under this share of the start's figure (fades, shrinks). */
  fadeMin: 0.6,
  /** Check 2: only runs of at least this many neighboring frames. */
  runMin: 2,
  /** Start colors closer than this are one shade group. */
  groupNear: 24,
  /** Check 2: flagged when the frame's mix of shade groups differs from the
   *  start's by more than this (half the sum of the share differences, 0 to 1). */
  mixMax: 0.5,
  /** With more colors than this in the reference, it is not pixel art and the check says nothing. */
  maxReferenceColors: 1024,
  /** With more distinct colors than this in all the frames together, they are not pixel art either. */
  maxFrameColors: 16384,
  /** The character's own shades are still there when a frame holds this part of them. */
  keptMin: 0.6,
} as const;

type Rgb = readonly [number, number, number];

interface Figure {
  /** How many figure pixels, and which (y * width + x). */
  count: number;
  mask: Uint8Array;
}

function isBackground(d: RgbaImage['data'], i: number, bg: Rgb | null | undefined): boolean {
  if (d[i + 3] < THRESHOLDS.figureAlpha) return true;
  if (!bg) return false;
  const dr = d[i] - bg[0], dg = d[i + 1] - bg[1], db = d[i + 2] - bg[2];
  return dr * dr + dg * dg + db * db <= THRESHOLDS.backgroundNear * THRESHOLDS.backgroundNear;
}

function figureOf(img: RgbaImage, bg: Rgb | null | undefined): Figure {
  const { width: w, height: h, data: d } = img;
  const mask = new Uint8Array(w * h);
  let count = 0;
  for (let p = 0; p < w * h; p++) {
    if (isBackground(d, p * 4, bg)) continue;
    mask[p] = 1; count++;
  }
  return { count, mask };
}

/** A figure's colors, as 0xRRGGBB, with how many pixels have each. */
function colorCounts(img: RgbaImage, fig: Figure): Map<number, number> {
  const counts = new Map<number, number>();
  const d = img.data;
  for (let p = 0; p < fig.mask.length; p++) {
    if (!fig.mask[p]) continue;
    const v = (d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2];
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return counts;
}

const rgbOf = (v: number): Rgb => [(v >> 16) & 255, (v >> 8) & 255, v & 255];
const dist2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Squared distance from c to the segment a..b, in RGB. */
function segDist2(c: Rgb, a: Rgb, b: Rgb): number {
  const ab0 = b[0] - a[0], ab1 = b[1] - a[1], ab2 = b[2] - a[2];
  const len = ab0 * ab0 + ab1 * ab1 + ab2 * ab2;
  let t = len ? ((c[0] - a[0]) * ab0 + (c[1] - a[1]) * ab1 + (c[2] - a[2]) * ab2) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const e0 = a[0] + t * ab0 - c[0], e1 = a[1] + t * ab1 - c[1], e2 = a[2] + t * ab2 - c[2];
  return e0 * e0 + e1 * e1 + e2 * e2;
}

/** The reference's shades: its colors in groups of near shades (most used
 *  first), how many reference pixels each group has, and a test that puts any
 *  color in the group of its nearest reference color (or, with a background,
 *  of the nearest mix of one with it: a fade's half-faded pixels), or in none
 *  (-1) when it is far from them all. Memoized per color. */
function shadesOf(ref: Map<number, number>, bg: Rgb | null | undefined): { groupCounts: number[]; groupOf: (v: number) => number } {
  const colors = [...ref.entries()].sort((x, y) => y[1] - x[1]);
  const seeds: Rgb[] = [];
  const groupCounts: number[] = [];
  const members: { rgb: Rgb; group: number }[] = [];
  const g2 = THRESHOLDS.groupNear * THRESHOLDS.groupNear;
  for (const [v, n] of colors) {
    const rgb = rgbOf(v);
    let g = seeds.findIndex((s) => dist2(s, rgb) <= g2);
    if (g < 0) { g = seeds.length; seeds.push(rgb); groupCounts.push(0); }
    groupCounts[g] += n;
    members.push({ rgb, group: g });
  }
  const lim = THRESHOLDS.near * THRESHOLDS.near;
  // Without a background, only reference colors within `near` can match, so
  // they are looked up in a grid of `near`-sized cells: a color checks its own
  // cell and the 26 around it (AUDIT 2026-12-23-036 L3: thousands of colors).
  const CELL = THRESHOLDS.near;
  const cellKey = (r: number, g: number, b: number) => (Math.floor(r / CELL) * 64 + Math.floor(g / CELL)) * 64 + Math.floor(b / CELL);
  const grid = new Map<number, { rgb: Rgb; group: number }[]>();
  if (!bg) {
    for (const m of members) {
      const k = cellKey(m.rgb[0], m.rgb[1], m.rgb[2]);
      const list = grid.get(k);
      if (list) list.push(m); else grid.set(k, [m]);
    }
  }
  const memo = new Map<number, number>();
  const groupOf = (v: number) => {
    const known = memo.get(v);
    if (known !== undefined) return known;
    const c = rgbOf(v);
    // The nearest reference color; with a background, the nearest line from
    // a reference color to the background, so a fade's half-faded pixel goes
    // with the color it fades from.
    let best = -1, bestD = Infinity;
    if (bg) {
      for (const m of members) {
        const d = segDist2(c, m.rgb, bg);
        if (d < bestD) { bestD = d; best = m.group; }
      }
    } else {
      const cr = Math.floor(c[0] / CELL), cg = Math.floor(c[1] / CELL), cb = Math.floor(c[2] / CELL);
      for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
        const list = grid.get(((cr + dr) * 64 + (cg + dg)) * 64 + (cb + db));
        if (!list) continue;
        for (const m of list) {
          const d = dist2(c, m.rgb);
          if (d < bestD) { bestD = d; best = m.group; }
        }
      }
    }
    if (bestD > lim) best = -1;
    memo.set(v, best);
    return best;
  };
  return { groupCounts, groupOf };
}

/** Whether pixel p of frame i may count as leftover: always without a
 *  delivered sheet (or its frame is another size), else only where the
 *  delivered frame has the fill's pink. */
function deliveredPinkAt(delivered: readonly RgbaImage[] | undefined, i: number, frame: RgbaImage): ((p: number) => boolean) | null {
  const dv = delivered?.[i];
  if (!dv || dv.width !== frame.width || dv.height !== frame.height) return null;
  const d = dv.data;
  return (p) => isFill(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]);
}

/** Whether a pixel's color is the fill's pink-magenta. */
function isFill(r: number, g: number, b: number): boolean {
  return r - g >= THRESHOLDS.fillOver && b - g >= THRESHOLDS.fillOver && Math.abs(r - b) <= THRESHOLDS.fillRedBlue;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Keeps only runs of at least `min` neighboring frames. */
function runsOnly(frames: number[], min: number): number[] {
  const out: number[] = [];
  let run: number[] = [];
  const flush = () => { if (run.length >= min) out.push(...run); run = []; };
  for (const f of frames) {
    if (run.length && f !== run[run.length - 1] + 1) flush();
    run.push(f);
  }
  flush();
  return out;
}

/** The leftover background check and check 2 on a result's frames, as
 *  steps: it stops after each frame's piece of work, so a caller can give
 *  the page a turn between them (CHK-L1). checkResult runs it in one go. */
function* checkResultSteps(input: ResultCheckInput): Generator<void, ResultCheckResult, void> {
  const { frames, background } = input;
  if (!frames.length) return { leftover: [], changed: [], reference: 'none', measures: [] };
  const fw = frames[0].width, fh = frames[0].height;
  const figs: Figure[] = [];
  for (const f of frames) {
    figs.push(figureOf(f, background));
    yield;
  }
  const start = input.start ?? null;
  const startFig = start ? figureOf(start, background) : null;
  const usableStart = start && startFig && startFig.count > 0 ? start : null;
  // The start compares directly when it is the frame's size (HQ -022); at
  // another size only its colors are used, and sizes come from the frames.
  const sameSize = !!usableStart && usableStart.width === fw && usableStart.height === fh;
  const reference: ResultCheckResult['reference'] = usableStart ? (sameSize ? 'start' : 'start-colors') : figs[0].count ? 'frame-1' : 'none';
  if (reference === 'none') return { leftover: [], changed: [], reference, measures: [] };

  const refImg = usableStart ?? frames[0];
  const refFig = usableStart ? (startFig as Figure) : figs[0];
  const refColors = colorCounts(refImg, refFig);
  // A smooth picture with thousands of colors is not what these checks were
  // measured on, and would take seconds (AUDIT 2026-12-23-036 L3): say nothing.
  if (refColors.size > THRESHOLDS.maxReferenceColors) return { leftover: [], changed: [], reference: 'none', measures: [] };
  // The same for the frames, which bounds the time with a background too
  // (AUDIT 2026-12-23-039 R2-L2).
  const frameColors = new Set<number>();
  for (let i = 0; i < frames.length && frameColors.size <= THRESHOLDS.maxFrameColors; i++) {
    const d = frames[i].data, mask = figs[i].mask;
    for (let p = 0; p < mask.length; p++) if (mask[p]) frameColors.add((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]);
    yield;
  }
  if (frameColors.size > THRESHOLDS.maxFrameColors) return { leftover: [], changed: [], reference: 'none', measures: [] };
  const { groupCounts, groupOf } = shadesOf(refColors, background);
  const groups = groupCounts.length;
  const refTotal = refFig.count;
  const nonEmpty = figs.map((f) => f.count).filter((c) => c > 0);
  // The size to compare with: the start's figure, or the frames' median when
  // that is larger. On our own skeleton strips the model drew the figure 1.2
  // and 2.1 times the start's pixel count at the same frame size; a Destroy
  // that fades pulls the median down, and the start then holds the size.
  const refArea = sizeToCompare(sameSize || !usableStart ? refFig.count : 0, nonEmpty);
  // The character's own size for "its shades are still there": the smaller of
  // the start's figure and the frames' lower quarter, so frames with something
  // added (a disc in half of them) do not raise it.
  const lowerQuarter = [...nonEmpty].sort((a, b) => a - b)[Math.floor((nonEmpty.length - 1) / 4)];
  const ownArea = sameSize || !usableStart ? Math.min(refFig.count, lowerQuarter) : lowerQuarter;
  // Leftover background needs a start: the colors it has are the character's.
  const leftoverOn = !!usableStart && input.checkLeftover !== false;

  // Each frame's pixels by shade group, and how many are far (no group).
  const perOf = (fig: Figure, i: number) => {
    const d = frames[i].data;
    const counts = new Array<number>(groups).fill(0);
    let farCount = 0;
    for (let p = 0; p < fig.mask.length; p++) {
      if (!fig.mask[p]) continue;
      const g = groupOf((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]);
      if (g < 0) farCount++; else counts[g]++;
    }
    return { counts, farCount };
  };
  const per: { counts: number[]; farCount: number }[] = [];
  for (let i = 0; i < figs.length; i++) {
    per.push(perOf(figs[i], i));
    yield;
  }

  const measureOf = (fig: Figure, i: number): FrameMeasures => {
    const { counts, farCount } = per[i];
    if (!fig.count) return { count: 0, size: 0, nearShare: 0, mix: 0, fill: 0, kept: 0, shadesKept: false };
    // How far the frame's mix of shades is from the reference's (0 to 1).
    let mix = farCount / fig.count;
    for (let g = 0; g < groups; g++) mix += Math.abs(counts[g] / fig.count - groupCounts[g] / refTotal);
    // Leftover background: the fill's pink-magenta in colors the start does
    // not have (nor their fades into the background).
    let fill = 0;
    if (leftoverOn) {
      const d = frames[i].data;
      const had = deliveredPinkAt(input.delivered, i, frames[i]);
      for (let p = 0; p < fig.mask.length; p++) {
        if (!fig.mask[p] || !isFill(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) || (had && !had(p))) continue;
        if (groupOf((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]) < 0) fill++;
      }
    }
    // How much of the character's own shades the frame holds: each shade up
    // to its share of the character's size (so pixels added on top do not
    // count), as a part of that size.
    let kept = 0;
    for (let g = 0; g < groups; g++) kept += Math.min(counts[g], (groupCounts[g] / refTotal) * ownArea);
    kept /= ownArea;
    return { count: fig.count, size: fig.count / refArea, nearShare: 1 - farCount / fig.count, mix: mix / 2, fill, kept, shadesKept: kept >= THRESHOLDS.keptMin };
  };
  const measures: FrameMeasures[] = [];
  for (let i = 0; i < figs.length; i++) {
    measures.push(measureOf(figs[i], i));
    yield;
  }

  // Check 2: the character changed. A frame far from the reference (few
  // pixels near its colors, a far mix of shades, or much bigger) is someone
  // else only if one of the reference's large shades is gone (HQ -037).
  const far = measures.map((m) => m.count > 0 && m.size >= THRESHOLDS.fadeMin
    && (m.nearShare < THRESHOLDS.changedNearShare || m.size > THRESHOLDS.growMax || m.mix > THRESHOLDS.mixMax));
  const changedRaw: number[] = [];
  measures.forEach((m, i) => { if (far[i] && !m.shadesKept) changedRaw.push(i); });
  const changed = runsOnly(changedRaw, THRESHOLDS.runMin);

  // Leftover background: a frame with enough of the fill's pink.
  const leftover: number[] = [];
  if (leftoverOn) {
    const fillMin = leftoverMin(refArea);
    measures.forEach((m, i) => { if (m.count > 0 && m.fill >= fillMin) leftover.push(i); });
  }
  return { leftover, changed, reference, measures };
}

/** Runs steps in one go. */
function drain<T>(steps: Generator<void, T, void>): T {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** Runs steps in slices: `turn` is awaited after each piece of work (it
 *  gives the page a turn when one is due), and the run ends with null at the
 *  first piece after `stopped` says so (the result replaced or left). */
async function drainInSlices<T>(steps: Generator<void, T, void>, turn: () => Promise<void>, stopped: () => boolean): Promise<T | null> {
  let r = steps.next();
  while (!r.done) {
    await turn();
    if (stopped()) return null;
    r = steps.next();
  }
  return r.value;
}

/** The leftover background check and check 2 on a result's frames. */
export function checkResult(input: ResultCheckInput): ResultCheckResult {
  return drain(checkResultSteps(input));
}

/** The same in slices (CHK-L1); null when stopped. */
export function checkResultInSlices(input: ResultCheckInput, turn: () => Promise<void>, stopped: () => boolean): Promise<ResultCheckResult | null> {
  return drainInSlices(checkResultSteps(input), turn, stopped);
}

/** The size the frames are compared with: the start's figure when given (at
 *  the frame's size), or the frames' median when that is larger. */
function sizeToCompare(startCount: number, frameCounts: number[]): number {
  return Math.max(startCount, median(frameCounts));
}

/** The fill's pink that marks a frame, for that size. */
function leftoverMin(area: number): number {
  return Math.max(THRESHOLDS.fillMinPixels, THRESHOLDS.fillShare * area);
}

/** What a clean changed. */
export interface LeftoverCleaned {
  /** Pixels made see-through (or the background color, on an opaque sheet). */
  cleared: number;
  /** Dark pixels of the fill's pink (the outline mixed with it) that lost their magenta and kept their alpha. */
  despilled: number;
  /** Pixels of the fill's pink closed in by the art that took the color around them. */
  filled: number;
  /** Pixels of the fill's pink it could not tell from art: left, and marked (leftoverSettle). */
  asked: number;
  /** The frames (sheet order) where it left such pink, for the card's line
   *  (DESIGN's ticket leftover-on-open, sections 8.1 and 8.3). */
  askedFrames: number[];
  /** Those pixels by frame (indices within the frame), for "See it in the
   *  editor", which shows them as its marks (HQ 2026-12-30-093). */
  askedAt: { frame: number; idx: Int32Array }[];
  /** Frames named where pink close to the start's own colors (not its exact
   *  colors) was left alone, as many pixels as would mark a frame: the card
   *  says so (DESIGN 2026-12-27-036). */
  heldBack: number[];
}

/**
 * Cleans the leftover background the check counts, in place, on the frames
 * named (sheet order, 0-based), against the same start (HQ 2026-12-27-023):
 * the fill's pink-magenta in colors the start does not have, settled as the
 * editor's Clean settles its magenta (leftoverSettle; HQ 2026-12-30-046):
 * cleared at the outside, the outline mixed with it despilled so it keeps
 * its shape, a speck closed in by the art given the color around it, a flat
 * pocket with an outline opened when the frames show it changing, an area
 * that touches no other figure pixel cleared, and what it cannot tell from
 * art left and counted as asked.
 * Nothing is cleaned without a start, as nothing was looked for, and nothing
 * in a color within 48 of the start's (so some pink near a character's own
 * may stay: the card checks again after it, and the frames where enough of
 * it stays come back as heldBack). A cleared pixel is see-through, or the
 * background color on an opaque sheet. A second clean changes nothing.
 */
export function cleanLeftover(input: ResultCheckInput, which: readonly number[]): LeftoverCleaned {
  return drain(cleanLeftoverSteps(input, which));
}

/** The same in slices (HQ 2026-12-30-069, as CHK-L1); null when stopped,
 *  with the frames cleaned so far already changed (the caller drops them). */
export function cleanLeftoverInSlices(input: ResultCheckInput, which: readonly number[], turn: () => Promise<void>, stopped: () => boolean): Promise<LeftoverCleaned | null> {
  return drainInSlices(cleanLeftoverSteps(input, which), turn, stopped);
}

/** cleanLeftover as steps: a frame's figure, its pink, its pockets and its
 *  settle each a piece, and the settle in pieces of its own. */
function* cleanLeftoverSteps(input: ResultCheckInput, which: readonly number[]): Generator<void, LeftoverCleaned, void> {
  const { frames, background } = input;
  const done: LeftoverCleaned = { cleared: 0, despilled: 0, filled: 0, asked: 0, askedFrames: [], askedAt: [], heldBack: [] };
  const start = input.start ?? null;
  if (!frames.length || !start || input.checkLeftover === false) return done;
  const startFig = figureOf(start, background);
  if (!startFig.count) return done;
  const refColors = colorCounts(start, startFig);
  if (refColors.size > THRESHOLDS.maxReferenceColors) return done;
  const { groupOf } = shadesOf(refColors, background);
  // As many pixels as would mark a frame, against the same size as the
  // check's own (AUDIT 2026-12-27-039 L1), measured before any change.
  const sameSize = start.width === frames[0].width && start.height === frames[0].height;
  yield;
  const figs: Figure[] = [];
  for (const f of frames) {
    figs.push(figureOf(f, background));
    yield;
  }
  const frameCounts = figs.map((g) => g.count).filter((c) => c > 0);
  const heldMin = leftoverMin(sizeToCompare(sameSize ? startFig.count : 0, frameCounts));
  const size = Math.max(1, Math.floor(input.artPixel ?? 1));
  // Each frame's pink the start does not have; pink close to the start's own
  // colors, not its exact colors, is left alone and counted. With the
  // delivered sheet given, only pink it had at that pixel.
  const lookAt = (f: RgbaImage, i: number) => {
    const { width: w, height: h, data: d } = f;
    const fig = figs[i];
    const pink = new Uint8Array(w * h);
    let held = 0;
    const had = deliveredPinkAt(input.delivered, i, f);
    for (let p = 0; p < w * h; p++) {
      if (!fig.mask[p] || !isFill(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) || (had && !had(p))) continue;
      const c = (d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2];
      if (groupOf(c) < 0) pink[p] = 1;
      else if (!refColors.has(c)) held++;
    }
    return { fig, pink, held };
  };
  const looked: ReturnType<typeof lookAt>[] = [];
  for (let i = 0; i < frames.length; i++) {
    looked.push(lookAt(frames[i], i));
    yield;
  }
  // Every frame's pockets, so a pocket opens only when the frames show it
  // changing (measured before any change).
  const pockets: PocketSign[][] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    pockets.push((yield* settleSteps(f.data, f.width, f.height, looked[i].pink, looked[i].fig.mask, size, [], { signsOnly: true })).pockets);
    yield;
  }
  for (const i of new Set(which)) {
    const f = frames[i];
    if (!f) continue;
    const { fig, pink, held } = looked[i];
    if (held >= heldMin) done.heldBack.push(i);
    const settled = yield* settleSteps(f.data, f.width, f.height, pink, fig.mask, size, pockets.filter((_, j) => j !== i), { openChanging: true });
    yield* applySettledSteps(f.data, settled, background);
    done.cleared += settled.clear;
    done.despilled += settled.despill;
    done.filled += settled.fill;
    done.asked += settled.ask;
    if (settled.ask > 0) {
      done.askedFrames.push(i);
      const idx: number[] = [];
      for (let p = 0; p < settled.kinds.length; p++) if (settled.kinds[p] === SETTLE_ASK) idx.push(p);
      done.askedAt.push({ frame: i, idx: Int32Array.from(idx) });
    }
    yield;
  }
  return done;
}

// ---------------------------------------------------------------------------
// The look checks (HQ 2026-12-29-404 item 2, -407; DESIGN -405; research/
// checking-frames-by-code-2026-12-29.md): the frames against each other, not
// against the start, each check naming its worst frame only.
//   A color that vanishes: a color most frames have in some amount, down to
//   under a quarter of it in one frame (a glove, a trim).
//   A color that appears: a color most frames lack, over 2% of one frame;
//   never the fill's pink, which is the leftover check's.
//   Drift, in loops that stay in place: the lowest row, the height or the
//   middle of one frame off the frames' median.
//   One odd frame: a frame that overlaps neither neighbor, while the two
//   neighbors overlap each other well, each after a shift of a few pixels.
// Measures and limits are apart, so the limits can be tuned on measures taken
// once (BUILD-2's tuning, numbers in the post). Pure, like the rest.

/** Why the drift check names a frame, in DESIGN's order (first wins). */
export type DriftCause = 'feet' | 'size' | 'sideways';

/** The look checks' findings: per check, the sheet frame (0-based) it names,
 *  or null. A color is '#RRGGBB'. */
export interface LookFlags {
  vanish: { frame: number; color: string } | null;
  appear: { frame: number; color: string } | null;
  drift: { frame: number; cause: DriftCause } | null;
  odd: { frame: number } | null;
}

export interface LookInput {
  /** The result's frames, in sheet order, all the same size. */
  frames: readonly RgbaImage[];
  /** An opaque background color left in the frames, if any. */
  background?: readonly [number, number, number] | null;
  /** Which checks run; each off unless set (the card sets them by action). */
  vanish?: boolean;
  appear?: boolean;
  /** The feet and the size. */
  drift?: boolean;
  sideways?: boolean;
  odd?: boolean;
  /** The frames loop, so the last one's neighbor is the first (odd frame). */
  loops?: boolean;
}

export const LOOK_LIMITS = {
  /** Under this many frames with a figure, no look check says anything. */
  minFrames: 4,
  /** Colors closer than this (RGB distance) count as one. */
  colorMerge: 24,
  /** Drift: bits under this many pixels... */
  speckMin: 3,
  /** ...or this share of the frames' median figure, if more, are not counted
   *  in a frame's box (sparks, dust, a stray pixel). */
  speckShare: 0.005,
  /** Feet: the lowest row off the median by more than this many pixels... */
  feetPx: 1,
  /** ...or this share of the frame's height, if more. */
  feetShare: 0.02,
  /** Size: the height off the median by more than this many pixels... */
  sizePx: 2,
  /** ...or this share of the median height, if more. */
  sizeShare: 0.06,
  /** Sideways: the middle off the median by more than this many pixels... */
  sidePx: 2,
  /** ...or this share of the frame's width, if more. */
  sideShare: 0.05,
  /** Vanish: only colors most frames have at least this many pixels of... */
  lostMinPx: 4,
  /** ...or this share of the median figure, if more... */
  lostMinShare: 0.01,
  /** ...and a frame is named when it has under this part of that usual amount. */
  lostBelow: 0.25,
  /** Appear: a frame is named when a color covers over this share of it... */
  gainedShare: 0.02,
  /** ...and the frames' usual amount of it is under this part of that. */
  gainedUsualBelow: 0.1,
  /** Every look check names a frame only when it also stands apart from its
   *  neighbors (one frame, not a slow change): drift, off each neighbor by
   *  more than this part of the limit... */
  driftNeighbors: 1,
  /** ...vanish, each neighbor holding at least this part of the usual amount... */
  lostNeighbors: 0.75,
  /** ...appear, each neighbor under gainedUsualBelow of the frame's amount too. */
  gainedNeighbors: true,
  /** Odd frame: the shift tried each way, in pixels. */
  oddShift: 3,
  /** Odd frame: only with at least this many frames (in a short loop every
   *  frame is far from its neighbors). */
  oddMinFrames: 6,
  /** Odd frame: named when its overlap with each neighbor is under this part
   *  of the neighbors' overlap with each other... */
  oddBelow: 0.5,
  /** ...and the neighbors overlap each other at least this much. */
  oddNeighbors: 0.3,
};

export type LookLimits = typeof LOOK_LIMITS;

/** What the look checks measure, once per picture. */
export interface LookMeasures {
  width: number;
  height: number;
  /** Figure pixels per frame (0: an empty frame, skipped). */
  count: number[];
  /** Per frame, its figure without specks: lowest row, highest row, middle
   *  (mean x); NaN when nothing is left. */
  bottom: number[];
  top: number[];
  middle: number[];
  /** The merged colors, most used first, as 0xRRGGBB. */
  colors: number[];
  /** Per frame, its pixels of each merged color. */
  colorCounts: number[][];
  /** Best overlap of frame i with frame i + 1 (the last with the first). */
  overlapNext: number[];
  /** Best overlap of frame i - 1 with frame i + 1, around each frame. */
  overlapAround: number[];
  /** Whether the frames are too many colors to be pixel art. */
  notPixelArt: boolean;
}

const hexOf = (v: number) => `#${v.toString(16).padStart(6, '0').toUpperCase()}`;

/** A mask without its small bits: 8-connected parts under `min` pixels go. */
function withoutSpecks(mask: Uint8Array, w: number, h: number, min: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  const part: number[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    part.length = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const p = stack.pop() as number;
      part.push(p);
      const x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (part.length >= min) for (const p of part) out[p] = 1;
  }
  return out;
}

/** The best overlap of two frames, b shifted by up to `shift` pixels each
 *  way: the pixels both have in the same merged color, over the pixels
 *  either has. `a` and `b` hold each pixel's merged color plus 1, 0 for none.
 *  A flipped or swapped frame keeps much of its outline, so colors count. */
function* bestOverlap(a: Int32Array, b: Int32Array, w: number, h: number, shift: number): Generator<void, number, void> {
  const xs: number[] = [], ys: number[] = [], cs: number[] = [];
  let nb = 0;
  for (let p = 0; p < a.length; p++) {
    if (b[p]) nb++;
    if (a[p]) { xs.push(p % w); ys.push((p / w) | 0); cs.push(a[p]); }
  }
  const na = xs.length;
  if (na === 0 || nb === 0) return 0;
  let best = 0;
  for (let dy = -shift; dy <= shift; dy++) {
    // A row of shifts, then a stop (CHK-L1).
    if (dy > -shift) yield;
    for (let dx = -shift; dx <= shift; dx++) {
      let same = 0;
      for (let k = 0; k < na; k++) {
        const x = xs[k] + dx, y = ys[k] + dy;
        if (x >= 0 && y >= 0 && x < w && y < h && b[y * w + x] === cs[k]) same++;
      }
      const o = same / (na + nb - same);
      if (o > best) best = o;
    }
  }
  return best;
}

/** Everything the look checks need from the frames, measured once, as
 *  steps: it stops after each piece of work (a frame, a pair of frames, a
 *  batch of colors), so a caller can give the page a turn between pieces
 *  (CHK-L1, AUDIT ship-6-checks-r1). lookMeasures runs it in one go. */
function* lookMeasureSteps(input: Pick<LookInput, 'frames' | 'background'>, limits: LookLimits): Generator<void, LookMeasures, void> {
  const { frames, background } = input;
  const w = frames[0]?.width ?? 0, h = frames[0]?.height ?? 0;
  const n = frames.length;
  const figs: Figure[] = [];
  for (const f of frames) {
    figs.push(figureOf(f, background));
    yield;
  }
  const count = figs.map((f) => f.count);
  const empty: LookMeasures = {
    width: w, height: h, count, bottom: [], top: [], middle: [], colors: [], colorCounts: [], overlapNext: [], overlapAround: [], notPixelArt: false,
  };
  // The frames' colors, merged within colorMerge, most used first.
  const totals = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const d = frames[i].data, mask = figs[i].mask;
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p]) continue;
      const v = (d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2];
      totals.set(v, (totals.get(v) ?? 0) + 1);
    }
    if (totals.size > THRESHOLDS.maxFrameColors) return { ...empty, notPixelArt: true };
    yield;
  }
  const merge2 = limits.colorMerge * limits.colorMerge;
  const seeds: Rgb[] = [];
  const colors: number[] = [];
  const clusterOf = new Map<number, number>();
  let done = 0;
  for (const [v] of [...totals.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0])) {
    const rgb = rgbOf(v);
    let k = seeds.findIndex((s) => dist2(s, rgb) < merge2);
    if (k < 0) { k = seeds.length; seeds.push(rgb); colors.push(v); }
    clusterOf.set(v, k);
    if (++done % 256 === 0) yield;
  }
  // Each pixel's merged color plus 1 (0: not the figure), and the counts.
  const colorMaps: Int32Array[] = [];
  const colorCounts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const out = new Int32Array(w * h);
    const c = new Array<number>(colors.length).fill(0);
    const d = frames[i].data, mask = figs[i].mask;
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p]) continue;
      const k = clusterOf.get((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]) as number;
      out[p] = k + 1;
      c[k]++;
    }
    colorMaps.push(out);
    colorCounts.push(c);
    yield;
  }
  // Each frame's box and middle, without specks.
  const live = count.filter((c) => c > 0);
  const speck = Math.max(limits.speckMin, limits.speckShare * (live.length ? median(live) : 0));
  const bottom: number[] = [], top: number[] = [], middle: number[] = [];
  for (let i = 0; i < n; i++) {
    const m = count[i] > 0 ? withoutSpecks(figs[i].mask, w, h, speck) : null;
    let lo = -1, hi = -1, sx = 0, k = 0;
    if (m) for (let p = 0; p < m.length; p++) {
      if (!m[p]) continue;
      const y = (p / w) | 0;
      if (hi < 0) hi = y;
      lo = y;
      sx += p % w;
      k++;
    }
    bottom.push(k ? lo : NaN);
    top.push(k ? hi : NaN);
    middle.push(k ? sx / k : NaN);
    yield;
  }
  // Overlaps with the next frame and around each frame, a pair at a time.
  const ov = function* (i: number, j: number): Generator<void, number, void> {
    return count[i] > 0 && count[j] > 0 ? yield* bestOverlap(colorMaps[i], colorMaps[j], w, h, limits.oddShift) : 0;
  };
  const overlapNext: number[] = [];
  for (let i = 0; i < n; i++) {
    overlapNext.push(n > 1 ? yield* ov(i, (i + 1) % n) : 0);
    yield;
  }
  const overlapAround: number[] = [];
  for (let i = 0; i < n; i++) {
    overlapAround.push(n > 2 ? yield* ov((i - 1 + n) % n, (i + 1) % n) : 0);
    yield;
  }
  return { width: w, height: h, count, bottom, top, middle, colors, colorCounts, overlapNext, overlapAround, notPixelArt: false };
}

/** Everything the look checks need from the frames, measured once, in one go. */
export function lookMeasures(input: Pick<LookInput, 'frames' | 'background'>, limits: LookLimits = LOOK_LIMITS): LookMeasures {
  return drain(lookMeasureSteps(input, limits));
}

/** The same measures in slices: `turn` is awaited after each piece of work
 *  (it gives the page a turn when one is due), and the run ends with null at
 *  the first piece after `stopped` says so (the result replaced or left). */
export function lookMeasuresInSlices(
  input: Pick<LookInput, 'frames' | 'background'>,
  turn: () => Promise<void>,
  stopped: () => boolean,
  limits: LookLimits = LOOK_LIMITS
): Promise<LookMeasures | null> {
  return drainInSlices(lookMeasureSteps(input, limits), turn, stopped);
}

/** The look checks' findings from their measures. */
export function lookFlagsFrom(m: LookMeasures, input: Omit<LookInput, 'frames' | 'background'>, limits: LookLimits = LOOK_LIMITS): LookFlags {
  const none: LookFlags = { vanish: null, appear: null, drift: null, odd: null };
  const n = m.count.length;
  const liveIdx = m.count.map((c, i) => (c > 0 ? i : -1)).filter((i) => i >= 0);
  if (m.notPixelArt || liveIdx.length < limits.minFrames) return none;
  const medCount = median(liveIdx.map((i) => m.count[i]));
  const out: LookFlags = { ...none };
  // A frame's neighbors with a figure: around the loop when it loops, else
  // the one or two beside it.
  const at = new Map(liveIdx.map((i, j) => [i, j]));
  const neighbors = (i: number): number[] => {
    const j = at.get(i) as number, L = liveIdx.length;
    if (input.loops) return [liveIdx[(j - 1 + L) % L], liveIdx[(j + 1) % L]];
    return [j > 0 ? liveIdx[j - 1] : -1, j < L - 1 ? liveIdx[j + 1] : -1].filter((x) => x >= 0);
  };

  if (input.vanish || input.appear) {
    let lost: { frame: number; k: number; by: number } | null = null;
    let gained: { frame: number; k: number; by: number } | null = null;
    for (let k = 0; k < m.colors.length; k++) {
      const usual = median(liveIdx.map((i) => m.colorCounts[i][k]));
      // The fill's pink is the leftover check's, with its own words and Clean.
      const pink = isFill((m.colors[k] >> 16) & 255, (m.colors[k] >> 8) & 255, m.colors[k] & 255);
      const enough = usual >= Math.max(limits.lostMinPx, limits.lostMinShare * medCount);
      for (const i of liveIdx) {
        const c = m.colorCounts[i][k];
        if (input.vanish && enough && c < limits.lostBelow * usual
          && neighbors(i).every((b) => m.colorCounts[b][k] >= limits.lostNeighbors * usual)) {
          const by = usual - c;
          if (!lost || by > lost.by) lost = { frame: i, k, by };
        }
        if (input.appear && !pink && c > limits.gainedShare * m.count[i] && usual < limits.gainedUsualBelow * c
          && (!limits.gainedNeighbors || neighbors(i).every((b) => m.colorCounts[b][k] < limits.gainedUsualBelow * c))) {
          const by = c / m.count[i];
          if (!gained || by > gained.by) gained = { frame: i, k, by };
        }
      }
    }
    if (lost) out.vanish = { frame: lost.frame, color: hexOf(m.colors[lost.k]) };
    if (gained) out.appear = { frame: gained.frame, color: hexOf(m.colors[gained.k]) };
  }

  if (input.drift || input.sideways) {
    const steady = liveIdx.filter((i) => !Number.isNaN(m.bottom[i]));
    if (steady.length >= limits.minFrames) {
      const heights = steady.map((i) => m.bottom[i] - m.top[i] + 1);
      const medBottom = median(steady.map((i) => m.bottom[i]));
      const medHeight = median(heights);
      const medMiddle = median(steady.map((i) => m.middle[i]));
      const feetLim = Math.max(limits.feetPx, limits.feetShare * m.height);
      const sizeLim = Math.max(limits.sizePx, limits.sizeShare * medHeight);
      const sideLim = Math.max(limits.sidePx, limits.sideShare * m.width);
      const heightOf = (i: number) => m.bottom[i] - m.top[i] + 1;
      // Off the median, and off each neighbor too: [cause, how far, apart].
      const apart = (i: number, v: (x: number) => number, lim: number) =>
        neighbors(i).every((b) => !Number.isNaN(m.bottom[b]) && Math.abs(v(i) - v(b)) > limits.driftNeighbors * lim);
      let worst: { frame: number; cause: DriftCause; by: number } | null = null;
      steady.forEach((i) => {
        const by: [DriftCause, number, boolean][] = [];
        if (input.drift) {
          by.push(['feet', Math.abs(m.bottom[i] - medBottom) / feetLim, apart(i, (x) => m.bottom[x], feetLim)]);
          by.push(['size', Math.abs(heightOf(i) - medHeight) / sizeLim, apart(i, heightOf, sizeLim)]);
        }
        if (input.sideways) by.push(['sideways', Math.abs(m.middle[i] - medMiddle) / sideLim, apart(i, (x) => m.middle[x], sideLim)]);
        const failing = by.filter(([, r, away]) => r > 1 && away);
        if (!failing.length) return;
        const r = Math.max(...failing.map(([, x]) => x));
        if (!worst || r > worst.by) worst = { frame: i, cause: failing[0][0], by: r };
      });
      if (worst) out.drift = { frame: (worst as { frame: number }).frame, cause: (worst as { cause: DriftCause }).cause };
    }
  }

  if (input.odd && n >= limits.oddMinFrames) {
    let worst: { frame: number; by: number } | null = null;
    for (const i of liveIdx) {
      if (!input.loops && (i === 0 || i === n - 1)) continue;
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      if (m.count[a] === 0 || m.count[b] === 0) continue;
      const around = m.overlapAround[i];
      const by = Math.max(m.overlapNext[a], m.overlapNext[i]) / around;
      if (around < limits.oddNeighbors || by >= limits.oddBelow) continue;
      if (!worst || by < worst.by) worst = { frame: i, by };
    }
    if (worst) out.odd = { frame: (worst as { frame: number }).frame };
  }
  return out;
}

/** The look checks on a result's frames. */
export function checkLooks(input: LookInput, limits: LookLimits = LOOK_LIMITS): LookFlags {
  if (input.frames.length === 0) return { vanish: null, appear: null, drift: null, odd: null };
  return lookFlagsFrom(lookMeasures(input, limits), input, limits);
}

/** The look checks in slices (lookMeasuresInSlices); null when stopped. */
export async function checkLooksInSlices(
  input: LookInput,
  turn: () => Promise<void>,
  stopped: () => boolean,
  limits: LookLimits = LOOK_LIMITS
): Promise<LookFlags | null> {
  if (input.frames.length === 0) return { vanish: null, appear: null, drift: null, odd: null };
  const m = await lookMeasuresInSlices(input, turn, stopped, limits);
  return m === null ? null : lookFlagsFrom(m, input, limits);
}
