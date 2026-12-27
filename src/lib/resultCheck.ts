// The result check (design/tickets/result-check.md, draft 2; HQ 2026-12-23-015,
// -018, -022, -034; HQ 2026-12-27-018): checks on the frames of an Animate My
// Character result.
//   Leftover background, the card's one check (HQ 2026-12-27-018): background
//   left around the figure, the kind a person sees on the card. Two kinds:
//     - the fill's pink-magenta (the Animate fill is #ff00ff): fringes, halos,
//       sparks, in colors the start does not have;
//     - pale flat areas on the figure's outside: a pale color (near white or a
//       pale gray) that fills a whole square of paleBlock pixels, in an area of
//       that color touching the outside. Our renders snap leftover background
//       to the character's own palette, so it is told apart by where and how
//       it sits, not by its color alone: it counts only in a color the start
//       has, and only one the start does not itself fill flat on its outside
//       (a pale thing in a new color is new to the character: steam, a glow,
//       a prop; a pale color the start fills flat there is its own).
//   Check 2, the character changed: a frame that no longer looks like the
//   start. Kept for the full sheet check; the card does not show it (HQ
//   2026-12-27-018 item 2: it never fired on the ten runs).
// Pure: no import, no DOM, no network, and none of the card's types, so the
// full sheet check (BUILD-2, after L4) can reuse it. It works on sheet frames,
// in sheet order; the card turns them into places in its strip.
//
// The leftover thresholds were set on PILOT's ten Custom Action runs (Dec 27)
// and judged on the strips the first version was judged on
// (build/background-card-gate.md): the first judging run found a girl's cup in
// new pale colors marked, and the pale rule now keeps to the start's own
// small pale colors. The rule before them (something added: far
// colors, over-full shades, an area outside the start's box) marked a cape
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
//   - leftover background in a pale color the start does not have, or one it
//     fills flat on its outside (a white cape), is not looked for; the fill's
//     pink is looked for in any color the start does not have;
//   - leftover background that is not pale and not the fill's pink (a dark or
//     colored patch) is not looked for, and neither is anything added that is
//     not background (a second sword, a glow in the character's colors);
//   - leftover background inside the figure, away from its outside, is not
//     looked for, and small specks (under a flat square) are quiet;
//   - on an opaque sheet, a pink fringe between a start color and the
//     background reads as the figure's edge mixing into it (as a fade does),
//     so it is not counted; our renders come with a clear background.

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
  /** Pale flat-area pixels on the outside in the start's own small pale colors (see paleOutside). */
  pale: number;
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
  /** Leftover: a pixel is pale when its darkest channel is at least this... */
  paleMin: 180,
  /** ...and its channels differ by at most this (near white or a pale gray). */
  paleSpread: 50,
  /** Leftover: a pale pixel counts when the whole square this many pixels wide around it is its color. */
  paleBlock: 5,
  /** Leftover: a frame is marked at this many pale pixels... */
  paleMinPixels: 10,
  /** ...or this share of the figure, if more. */
  paleShare: 0.0005,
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

/** Whether a pixel's color is the fill's pink-magenta. */
function isFill(r: number, g: number, b: number): boolean {
  return r - g >= THRESHOLDS.fillOver && b - g >= THRESHOLDS.fillOver && Math.abs(r - b) <= THRESHOLDS.fillRedBlue;
}

/**
 * The figure's pale flat areas on its outside, by color: for each pale color
 * (THRESHOLDS.paleMin, paleSpread), how many of its pixels have the whole
 * paleBlock square around them in that color, counting only areas of that
 * color (8-connected) with a pixel next to the outside (a pixel left, right,
 * above or below that is not figure, or the frame's edge). A highlight inside
 * an outline never touches the outside; a thin blade or a speck has no whole
 * square; leftover background around the figure has both. With `flat`, each
 * pixel of a whole square is set to its color there (for the clean).
 */
function paleOutside(img: RgbaImage, fig: Figure, flat?: Int32Array): Map<number, number> {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const key = new Int32Array(n).fill(-1);
  for (let p = 0; p < n; p++) {
    if (!fig.mask[p]) continue;
    const r = d[p * 4], g = d[p * 4 + 1], b = d[p * 4 + 2];
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (lo >= THRESHOLDS.paleMin && hi - lo <= THRESHOLDS.paleSpread) key[p] = (r << 16) | (g << 8) | b;
  }
  const outside = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || !fig.mask[y * w + x];
  // Areas of one pale color, and whether each touches the outside.
  const area = new Int32Array(n).fill(-1);
  const touches: boolean[] = [];
  const stack: number[] = [];
  for (let first = 0; first < n; first++) {
    if (key[first] < 0 || area[first] >= 0) continue;
    const id = touches.length;
    let touch = false;
    area[first] = id; stack.push(first);
    while (stack.length) {
      const p = stack.pop() as number;
      const x = p % w, y = (p - x) / w;
      if (!touch && (outside(x - 1, y) || outside(x + 1, y) || outside(x, y - 1) || outside(x, y + 1))) touch = true;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || (dx === 0 && dy === 0)) continue;
          const q = yy * w + xx;
          if (area[q] < 0 && key[q] === key[first]) { area[q] = id; stack.push(q); }
        }
      }
    }
    touches.push(touch);
  }
  const R = (THRESHOLDS.paleBlock - 1) >> 1;
  const out = new Map<number, number>();
  for (let y = R; y < h - R; y++) {
    for (let x = R; x < w - R; x++) {
      const p = y * w + x, k = key[p];
      if (k < 0 || !touches[area[p]]) continue;
      let whole = true;
      for (let dy = -R; dy <= R && whole; dy++) for (let dx = -R; dx <= R; dx++) if (key[p + dy * w + dx] !== k) { whole = false; break; }
      if (!whole) continue;
      out.set(k, (out.get(k) ?? 0) + 1);
      // For the clean: every pixel of the whole square, with its color.
      if (flat) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) flat[p + dy * w + dx] = k;
    }
  }
  return out;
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

/** The leftover background check and check 2 on a result's frames. */
export function checkResult(input: ResultCheckInput): ResultCheckResult {
  const { frames, background } = input;
  if (!frames.length) return { leftover: [], changed: [], reference: 'none', measures: [] };
  const fw = frames[0].width, fh = frames[0].height;
  const figs = frames.map((f) => figureOf(f, background));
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
  const refArea = Math.max(sameSize || !usableStart ? refFig.count : 0, median(nonEmpty));
  // The character's own size for "its shades are still there": the smaller of
  // the start's figure and the frames' lower quarter, so frames with something
  // added (a disc in half of them) do not raise it.
  const lowerQuarter = [...nonEmpty].sort((a, b) => a - b)[Math.floor((nonEmpty.length - 1) / 4)];
  const ownArea = sameSize || !usableStart ? Math.min(refFig.count, lowerQuarter) : lowerQuarter;
  // Leftover background needs a start: its colors, and its own pale flat
  // areas on the outside (what the character itself fills flat there).
  const leftoverOn = !!usableStart && input.checkLeftover !== false;
  const startPale = leftoverOn ? paleOutside(refImg, refFig) : new Map<number, number>();

  // Each frame's pixels by shade group, and how many are far (no group).
  const per = figs.map((fig, i) => {
    const d = frames[i].data;
    const counts = new Array<number>(groups).fill(0);
    let farCount = 0;
    for (let p = 0; p < fig.mask.length; p++) {
      if (!fig.mask[p]) continue;
      const g = groupOf((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]);
      if (g < 0) farCount++; else counts[g]++;
    }
    return { counts, farCount };
  });

  const measures: FrameMeasures[] = figs.map((fig, i) => {
    const { counts, farCount } = per[i];
    if (!fig.count) return { count: 0, size: 0, nearShare: 0, mix: 0, fill: 0, pale: 0, kept: 0, shadesKept: false };
    // How far the frame's mix of shades is from the reference's (0 to 1).
    let mix = farCount / fig.count;
    for (let g = 0; g < groups; g++) mix += Math.abs(counts[g] / fig.count - groupCounts[g] / refTotal);
    // Leftover background: the fill's pink-magenta in colors the start does
    // not have (nor their fades into the background), and pale flat areas on
    // the outside in the start's own pale colors, less those it fills flat
    // on its outside itself.
    let fill = 0, pale = 0;
    if (leftoverOn) {
      const d = frames[i].data;
      for (let p = 0; p < fig.mask.length; p++) {
        if (!fig.mask[p] || !isFill(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])) continue;
        if (groupOf((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]) < 0) fill++;
      }
      for (const [c, k] of paleOutside(frames[i], fig)) if (refColors.has(c) && !startPale.has(c)) pale += k;
    }
    // How much of the character's own shades the frame holds: each shade up
    // to its share of the character's size (so pixels added on top do not
    // count), as a part of that size.
    let kept = 0;
    for (let g = 0; g < groups; g++) kept += Math.min(counts[g], (groupCounts[g] / refTotal) * ownArea);
    kept /= ownArea;
    return { count: fig.count, size: fig.count / refArea, nearShare: 1 - farCount / fig.count, mix: mix / 2, fill, pale, kept, shadesKept: kept >= THRESHOLDS.keptMin };
  });

  // Check 2: the character changed. A frame far from the reference (few
  // pixels near its colors, a far mix of shades, or much bigger) is someone
  // else only if one of the reference's large shades is gone (HQ -037).
  const far = measures.map((m) => m.count > 0 && m.size >= THRESHOLDS.fadeMin
    && (m.nearShare < THRESHOLDS.changedNearShare || m.size > THRESHOLDS.growMax || m.mix > THRESHOLDS.mixMax));
  const changedRaw: number[] = [];
  measures.forEach((m, i) => { if (far[i] && !m.shadesKept) changedRaw.push(i); });
  const changed = runsOnly(changedRaw, THRESHOLDS.runMin);

  // Leftover background: a frame with enough of either kind.
  const leftover: number[] = [];
  if (leftoverOn) {
    const fillMin = Math.max(THRESHOLDS.fillMinPixels, THRESHOLDS.fillShare * refArea);
    const paleMin = Math.max(THRESHOLDS.paleMinPixels, THRESHOLDS.paleShare * refArea);
    measures.forEach((m, i) => { if (m.count > 0 && (m.fill >= fillMin || m.pale >= paleMin)) leftover.push(i); });
  }
  return { leftover, changed, reference, measures };
}

/** What a clean changed. */
export interface LeftoverCleaned {
  /** Pixels made see-through (or the background color, on an opaque sheet). */
  cleared: number;
  /** Dark or closed-in pixels of the fill's pink that lost their magenta and kept their alpha. */
  despilled: number;
}

/** Luminance at or under this: outline blended with the fill (as the residue cleaner reads it). */
const DARK_LUMA = 90;

/**
 * Cleans the leftover background the check counts, in place, on the frames
 * named (sheet order, 0-based), against the same start (HQ 2026-12-27-023):
 * - the fill's pink-magenta in colors the start does not have, by area
 *   (8-connected): its bright pixels are cleared (a fringe, a halo, a spark,
 *   fill left in a gap, as the residue cleaner clears it), and so is an area
 *   that touches no other figure pixel; in an area that touches the art, the
 *   dark pixels (outline blended with the fill) lose their magenta and keep
 *   their alpha, so the outline keeps its shape;
 * - pale flat areas on the outside, as the check counts them: every pixel of
 *   a whole paleBlock square in such an area is cleared; a patch's thin edge
 *   that no square covers stays.
 * Nothing is cleaned without a start, as nothing was looked for. A cleared
 * pixel is see-through, or the background color on an opaque sheet. A second
 * clean changes nothing.
 */
export function cleanLeftover(input: ResultCheckInput, which: readonly number[]): LeftoverCleaned {
  const { frames, background } = input;
  const done: LeftoverCleaned = { cleared: 0, despilled: 0 };
  const start = input.start ?? null;
  if (!frames.length || !start || input.checkLeftover === false) return done;
  const startFig = figureOf(start, background);
  if (!startFig.count) return done;
  const refColors = colorCounts(start, startFig);
  if (refColors.size > THRESHOLDS.maxReferenceColors) return done;
  const { groupOf } = shadesOf(refColors, background);
  const startPale = paleOutside(start, startFig);
  for (const i of new Set(which)) {
    const f = frames[i];
    if (!f) continue;
    const { width: w, height: h, data: d } = f;
    const fig = figureOf(f, background);
    const clear = (p: number) => {
      if (background) { d[p * 4] = background[0]; d[p * 4 + 1] = background[1]; d[p * 4 + 2] = background[2]; d[p * 4 + 3] = 255; }
      else { d[p * 4] = 0; d[p * 4 + 1] = 0; d[p * 4 + 2] = 0; d[p * 4 + 3] = 0; }
      done.cleared++;
    };
    const despill = (p: number) => {
      const over = Math.min(d[p * 4], d[p * 4 + 2]) - d[p * 4 + 1];
      if (over <= 0) return;
      d[p * 4] -= over; d[p * 4 + 2] -= over;
      done.despilled++;
    };
    // The fill's pink the start does not have.
    const pink = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p++) {
      if (!fig.mask[p] || !isFill(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])) continue;
      if (groupOf((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]) < 0) pink[p] = 1;
    }
    // The pale flat areas the check counts here, found before any change.
    const flat = new Int32Array(w * h).fill(-1);
    paleOutside(f, fig, flat);
    // The pink, area by area, and whether the area touches other figure pixels (the art).
    const seen = new Uint8Array(w * h);
    const stack: number[] = [];
    for (let first = 0; first < w * h; first++) {
      if (!pink[first] || seen[first]) continue;
      const area: number[] = [];
      let art = false;
      seen[first] = 1; stack.push(first);
      while (stack.length) {
        const p = stack.pop() as number;
        area.push(p);
        const x = p % w, y = (p - x) / w;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if ((dx === 0 && dy === 0) || xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const q = yy * w + xx;
            if (pink[q]) { if (!seen[q]) { seen[q] = 1; stack.push(q); } } else if (fig.mask[q]) art = true;
          }
        }
      }
      for (const p of area) {
        const dark = 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2] <= DARK_LUMA;
        if (art && dark) despill(p);
        else clear(p);
      }
    }
    // Pale: only the colors the check counts (the start's own, not filled flat on its outside).
    for (let p = 0; p < w * h; p++) {
      const k = flat[p];
      if (k < 0 || !refColors.has(k) || startPale.has(k)) continue;
      clear(p);
    }
  }
  return done;
}
