// The result check (design/tickets/result-check.md, draft 2; HQ 2026-12-23-015,
// -018, -022, -034): two checks on the frames of an Animate My Character result.
//   Check 1, something added: a large area the starting picture cannot explain.
//   Check 2, the character changed: a frame that no longer looks like the start.
// Pure: no import, no DOM, no network, and none of the card's types, so the
// full sheet check (BUILD-2, after L4) can reuse it. It works on sheet frames,
// in sheet order; the card turns them into places in its strip.
//
// Thresholds (THRESHOLDS below) are frozen (HQ -034) at the values checked on
// our own strips (build/harness/result-check/results.txt): the ticket's, but
// check 1's area at 4.5% of the figure. A missed flag costs nothing new; a
// false flag costs a line and a "Not a problem", so when unsure it flags less.
//
// Beyond the ticket's rules, measured against the reference's shades (its
// colors, in groups of near shades):
//   - check 1 also counts the over-full shades (more than twice their share
//     of the reference, plus 1% slack), but only their pixels that make a
//     solid area (every pixel next to them also over-full): a pale disc in
//     the shade of a small white highlight counts; a change of pose (a body
//     lying down, a raised sword) does not (AUDIT 2026-12-23-036 M1);
//   - check 2 also flags a frame whose mix of shades is far from the
//     reference's: another figure whose colors sit near the first one's.
//     The ticket's "under half near" rule is kept as written, though the mix
//     rule implies it (the mix is never less than the share of far pixels);
//   - a frame far from the reference (few near pixels, a far mix, or over 2.5
//     times the size) is "the character changed" only if it has lost the
//     character's own shades (it holds under 60% of them, each counted up to
//     its share of the character's size). With them still there, it is
//     "something added" (HQ -037): the real disc reads as check 1.
// The size compared with is the larger of the start's figure and the frames'
// median: on our strips the model drew the figure 1.2 and 2.1 times the
// start's pixel count at the same frame size (HQ -034).
//
// One odd frame that check 2 would flag but the run rule drops (a hit flash) is
// quiet for both checks (HQ -037). A reference with more than 1024 colors, or
// frames with more than 16384 together, are not pixel art, and nothing is said.
//
// Known limits, for the full sheet check:
//   - check 1 is off on Attack (the card passes checkAdded: false), since a
//     slash arc is part of an attack, so on an Attack nothing is said of an
//     unwanted glow, a disc, or a figure drawn far too big in its own colors
//     (HQ -022 point 3; AUDIT -039 R2-L3);
//   - a different figure in the same colors and at the same size is not
//     caught (on our two wizard walks, one in the other's frames);
//   - a smaller different figure (under 60% of the size) is quiet for check 2
//     by the fade rule; check 1 catches it only by far colors or a solid area,
//     and only with a start (one of our painted cases, a third of the size, is
//     not caught);
//   - without a start, something added on top of the character (a disc) is
//     check 1's, which does not run, so nothing is said;
//   - a start drawn at another size than the run (a sibling run's frame 1 in
//     AUDIT's round) can make one solid over-full area: 1 false flag in 30;
//   - thin margins on our strips: an attack's slash reached 2.31 of the 2.5
//     growth limit, and a turning walk a shade mix of 0.41 of 0.5.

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
  /** Check 1; off on Attack results. Default on. */
  checkAdded?: boolean;
}

export interface ResultCheckResult {
  /** Sheet frames (0-based) flagged by check 1, less those check 2 flags. */
  added: number[];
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
  /** The largest area of far colors, in pixels. */
  farArea: number;
  /** Over-full shades' pixels that make a solid area. */
  excess: number;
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
  /** Check 1: an area at least this share of the figure (ticket: 4%; 4.5% keeps a turning walk of ours quiet)... */
  addedShare: 0.045,
  /** ...and never fewer pixels than this. */
  addedMinPixels: 12,
  /** Check 1: the start's box grown by this share of the frame on each side. */
  boxGrow: 0.25,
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
  /** Check 1: a shade group may hold up to this many times its share of the start... */
  excessFactor: 2,
  /** ...plus this share of the start's figure, before its extra pixels count as added. */
  excessSlack: 0.01,
  /** Check 2: flagged when the frame's mix of shade groups differs from the
   *  start's by more than this (half the sum of the share differences, 0 to 1). */
  mixMax: 0.5,
  /** Check 1: an over-full shade's pixel counts only with every pixel this near also in over-full shades. */
  solidRadius: 1,
  /** With more colors than this in the reference, it is not pixel art and the check says nothing. */
  maxReferenceColors: 1024,
  /** With more distinct colors than this in all the frames together, they are not pixel art either. */
  maxFrameColors: 16384,
  /** The character's own shades are still there when a frame holds this part of them. */
  keptMin: 0.6,
} as const;

type Rgb = readonly [number, number, number];

interface Figure {
  /** Figure pixel indices (y * width + x). */
  count: number;
  mask: Uint8Array;
  box: { x0: number; y0: number; x1: number; y1: number } | null;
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
  let count = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (isBackground(d, p * 4, bg)) continue;
      mask[p] = 1; count++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return { count, mask, box: count ? { x0, y0, x1, y1 } : null };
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

/** Calls `visit` with each 8-connected area of `on` pixels: its size and
 *  whether any of its pixels lies inside `box`. */
function eachArea(on: Uint8Array, w: number, h: number, box: Figure['box'], visit: (size: number, touchesBox: boolean) => void): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let first = 0; first < on.length; first++) {
    if (!on[first] || seen[first]) continue;
    let size = 0, touches = false;
    seen[first] = 1; stack.push(first);
    while (stack.length) {
      const p = stack.pop() as number;
      size++;
      const x = p % w, y = (p - x) / w;
      if (box && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) touches = true;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || (dx === 0 && dy === 0)) continue;
          const q = yy * w + xx;
          if (on[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
        }
      }
    }
    visit(size, touches);
  }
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

/** Both checks on a result's frames. */
export function checkResult(input: ResultCheckInput): ResultCheckResult {
  const { frames, background } = input;
  if (!frames.length) return { added: [], changed: [], reference: 'none', measures: [] };
  const fw = frames[0].width, fh = frames[0].height;
  const figs = frames.map((f) => figureOf(f, background));
  const start = input.start ?? null;
  const startFig = start ? figureOf(start, background) : null;
  const usableStart = start && startFig && startFig.count > 0 ? start : null;
  // The start compares directly when it is the frame's size (HQ -022); at
  // another size only its colors are used, and sizes come from the frames.
  const sameSize = !!usableStart && usableStart.width === fw && usableStart.height === fh;
  const reference: ResultCheckResult['reference'] = usableStart ? (sameSize ? 'start' : 'start-colors') : figs[0].count ? 'frame-1' : 'none';
  if (reference === 'none') return { added: [], changed: [], reference, measures: [] };

  const refImg = usableStart ?? frames[0];
  const refFig = usableStart ? (startFig as Figure) : figs[0];
  const refColors = colorCounts(refImg, refFig);
  // A smooth picture with thousands of colors is not what these checks were
  // measured on, and would take seconds (AUDIT 2026-12-23-036 L3): say nothing.
  if (refColors.size > THRESHOLDS.maxReferenceColors) return { added: [], changed: [], reference: 'none', measures: [] };
  // The same for the frames, which bounds the time with a background too
  // (AUDIT 2026-12-23-039 R2-L2).
  const frameColors = new Set<number>();
  for (let i = 0; i < frames.length && frameColors.size <= THRESHOLDS.maxFrameColors; i++) {
    const d = frames[i].data, mask = figs[i].mask;
    for (let p = 0; p < mask.length; p++) if (mask[p]) frameColors.add((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]);
  }
  if (frameColors.size > THRESHOLDS.maxFrameColors) return { added: [], changed: [], reference: 'none', measures: [] };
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
  // The box for check 1: the larger of the start's box and the frames' median
  // box (the model may draw the figure bigger than the start: AUDIT
  // 2026-12-23-039 R2-L1); the median box alone for a start of another size.
  const boxes = figs.map((f) => f.box).filter((b): b is NonNullable<Figure['box']> => b !== null);
  const medianBox = boxes.length ? { x0: median(boxes.map((b) => b.x0)), y0: median(boxes.map((b) => b.y0)), x1: median(boxes.map((b) => b.x1)), y1: median(boxes.map((b) => b.y1)) } : null;
  const ownBox = sameSize || !usableStart ? refFig.box : null;
  const refBox = ownBox && medianBox
    ? { x0: Math.min(ownBox.x0, medianBox.x0), y0: Math.min(ownBox.y0, medianBox.y0), x1: Math.max(ownBox.x1, medianBox.x1), y1: Math.max(ownBox.y1, medianBox.y1) }
    : ownBox ?? medianBox;

  // Each frame's pixels by shade group, and its far pixels (no group).
  const per = figs.map((fig, i) => {
    const d = frames[i].data;
    const counts = new Array<number>(groups).fill(0);
    const far = new Uint8Array(fig.mask.length);
    let farCount = 0;
    for (let p = 0; p < fig.mask.length; p++) {
      if (!fig.mask[p]) continue;
      const g = groupOf((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]);
      if (g < 0) { far[p] = 1; farCount++; } else counts[g]++;
    }
    return { counts, far, farCount };
  });

  const measures: FrameMeasures[] = figs.map((fig, i) => {
    const { counts, far, farCount } = per[i];
    if (!fig.count) return { count: 0, size: 0, nearShare: 0, mix: 0, farArea: 0, excess: 0, kept: 0, shadesKept: false };
    // How far the frame's mix of shades is from the reference's (0 to 1).
    let mix = farCount / fig.count;
    for (let g = 0; g < groups; g++) mix += Math.abs(counts[g] / fig.count - groupCounts[g] / refTotal);
    let farArea = 0;
    eachArea(far, fw, fh, null, (size) => { if (size > farArea) farArea = size; });
    // The over-full shades: more than twice their share of the reference (plus
    // slack). Their pixels count only where they make a solid area, so a thin
    // sword or a body's scattered shading does not count, and a disc does.
    const over = new Uint8Array(groups);
    for (let g = 0; g < groups; g++) {
      if (counts[g] - THRESHOLDS.excessFactor * (groupCounts[g] / refTotal) * fig.count - THRESHOLDS.excessSlack * refArea > 0) over[g] = 1;
    }
    const inOver = new Uint8Array(fig.mask.length);
    const d = frames[i].data;
    for (let p = 0; p < fig.mask.length; p++) {
      if (!fig.mask[p]) continue;
      const g = groupOf((d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2]);
      if (g >= 0 && over[g]) inOver[p] = 1;
    }
    let excess = 0;
    const R = THRESHOLDS.solidRadius;
    for (let y = R; y < fh - R; y++) {
      for (let x = R; x < fw - R; x++) {
        if (!inOver[y * fw + x]) continue;
        let solid = true;
        for (let dy = -R; dy <= R && solid; dy++) for (let dx = -R; dx <= R; dx++) if (!inOver[(y + dy) * fw + x + dx]) { solid = false; break; }
        if (solid) excess++;
      }
    }
    // Every large shade of the reference still there: then whatever else is
    // in the frame was added to the character, not someone else (HQ -037).
    // How much of the character's own shades the frame holds: each shade up
    // to its share of the character's size (so pixels added on top do not
    // count), as a part of that size.
    let kept = 0;
    for (let g = 0; g < groups; g++) kept += Math.min(counts[g], (groupCounts[g] / refTotal) * ownArea);
    kept /= ownArea;
    return { count: fig.count, size: fig.count / refArea, nearShare: 1 - farCount / fig.count, mix: mix / 2, farArea, excess, kept, shadesKept: kept >= THRESHOLDS.keptMin };
  });

  // Check 2: the character changed. A frame far from the reference (few
  // pixels near its colors, a far mix of shades, or much bigger) is someone
  // else only if one of the reference's large shades is gone; with them all
  // still there, it is something added (HQ -037), for check 1 below.
  const far = measures.map((m) => m.count > 0 && m.size >= THRESHOLDS.fadeMin
    && (m.nearShare < THRESHOLDS.changedNearShare || m.size > THRESHOLDS.growMax || m.mix > THRESHOLDS.mixMax));
  const changedRaw: number[] = [];
  measures.forEach((m, i) => { if (far[i] && !m.shadesKept) changedRaw.push(i); });
  const changed = runsOnly(changedRaw, THRESHOLDS.runMin);

  // Check 1: something added. Only with a start, and not on Attack.
  const added: number[] = [];
  if (usableStart && input.checkAdded !== false) {
    const min = Math.max(THRESHOLDS.addedMinPixels, THRESHOLDS.addedShare * refArea);
    const gx = THRESHOLDS.boxGrow * fw, gy = THRESHOLDS.boxGrow * fh;
    const grown = refBox ? { x0: refBox.x0 - gx, y0: refBox.y0 - gy, x1: refBox.x1 + gx, y1: refBox.y1 + gy } : null;
    figs.forEach((fig, i) => {
      // Check 2's frames, and one odd frame it would flag but the run rule
      // drops (a hit flash), are never check 1 (HQ -037; AUDIT -036 L1).
      if (!fig.count || changedRaw.includes(i)) return;
      // Far from the reference with all its large shades still there; or a
      // large area of colors the start cannot explain; or a solid area of
      // over-full shades (a pale disc in the shade of a small highlight)...
      let hit = far[i] || measures[i].farArea >= min || measures[i].excess >= min;
      // ...or a large area of the figure wholly outside the start's box, grown.
      if (!hit && grown) eachArea(fig.mask, fw, fh, grown, (size, touches) => { if (!touches && size >= min) hit = true; });
      if (hit) added.push(i);
    });
  }
  return { added, changed, reference, measures };
}
