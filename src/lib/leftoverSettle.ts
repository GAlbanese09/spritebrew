/**
 * What a clean does to each pixel of leftover background it found: one
 * answer for the editor's Clean leftover background (editorLeftover.ts) and
 * the result card's Clean (resultCheck.ts cleanLeftover), so the two never
 * disagree (BUILD-2's knight test, room 2026-12-30-043; HQ 2026-12-30-046).
 *
 * Each caller finds the key pixels its own way (the editor by color and by
 * reach, the card by the fill's pink far from the start's colors) and passes
 * them here as `cand`, with `figure`, the pixels that are part of the
 * picture (the rest is outside). The knight showed what the old cleans did
 * wrong: the key mixed into the outline was cleared, so the outline went;
 * key closed in by the armor was cleared to holes; specks off the cape were
 * left; a drawn trim was greyed and a drawn gem holed. So, per area of key
 * pixels (8-connected, but two that meet only at a corner join only through
 * a side neighbour that is key too, so key inside a stepped outline never
 * joins a halo outside it: AUDIT S7-H1):
 *
 * - **First, the art's own colors** (research 13, HQ 2026-12-30-063): where
 *   key reaches the outside, a dark color that is SETTLE.ownEdge of the
 *   picture's edge (an outline drawn in violet), read with the pure key set
 *   aside so a halo round it does not hide it (AUDIT S7-H2), is the art's,
 *   and is left;
 *   a color the art uses inside in quantity (SETTLE.ownShare of the
 *   picture, counting only pixels more than two art pixels from the
 *   outside, in areas that reach from the outside into the art: a cape, not
 *   a pocket) may be the art's or a thick patch of leftover, so it is
 *   marked, never taken (REV-CR-H1). Pure key (within SETTLE.pureTol of it)
 *   never counts: nobody draws in the key itself, so a halo or blob of it
 *   cannot vouch for itself. The key mixed into an outline comes in
 *   several strengths, each a small part of it. Key closed in by the art
 *   is judged as below.
 * - **Touching the outside:** an extra fringe outside the outline goes:
 *   within one art pixel (8-way, through key pixels) of the picture's
 *   outline and not of any other art; the outline it stood against is the
 *   edge. Any other dark pixel is the outline mixed with the key: it keeps
 *   its place and alpha and is repainted with the clean color among its
 *   neighbors (research 13's unmixing: the outline color first). A bright
 *   pixel where the outline should be, in a picture with an outline, is
 *   repainted too when it is a mix of the key and the outline's color F
 *   (observed = a F + (1 - a) key, within SETTLE.mixOff) with a at least
 *   SETTLE.repaintShare; otherwise it is mostly key, or no such mix, and
 *   goes.
 *   The outline is the dark colors (near shades pooled) that make up at
 *   least SETTLE.outlineShare of the art at the picture's outside, the key
 *   there taken away; with none, no fringe is told apart.
 * - **Closed in by art:**
 *   - all dark, against dark art, up to SETTLE.speckNoisyArt art pixels
 *     (outline mixed with the key): repainted, each pixel with its nearest
 *     art pixel's color;
 *   - flat, with the picture's outline round it, or between parts of
 *     different colors
 *     (a gap between an arm and the body, where the key is background seen
 *     through): opens, its dark pixels repainted, but only when the frames
 *     show it changing, or when every pixel of it is the key itself
 *     (within SETTLE.pureTol: nobody shades art in pure key, HQ
 *     2026-12-30-069). Only then in the editor: a swaying flat cape
 *     changes as a gap does (HQ -128 L4). The card's settle (openChanging)
 *     also opens one the frames show changing, never a speck of up to
 *     SETTLE.speckArt art pixels (AUDIT S7-L4). One of another color that holds its color and shape
 *     in the other frames, or in a picture with no other frames, is
 *     something drawn as far as anyone can tell, and is marked;
 *   - inside shading (the art round it one color in lighter or darker
 *     shades: red less green and blue less green within SETTLE.shadeTol of
 *     its commonest color's, for SETTLE.shadeShare of it), a speck up to
 *     SETTLE.speckArt art pixels, or a patch of mixed shades up to
 *     SETTLE.speckNoisyArt: takes the color around it, each pixel its
 *     nearest art pixel's, never a hole;
 *   - anything else, a flat trim or a gem among them: marked and asked about
 *     (SETTLE_ASK), never changed by Clean.
 * - **Touching no art** (a speck off the figure): cleared. The caller decides
 *   which of these it passes; the editor passes only small ones near the art,
 *   in a frame that has other leftover.
 *
 * Pure, on RGBA data (scripts/leftover-settle-test.mjs).
 */

/** Left as it is. */
export const SETTLE_NONE = 0;
/** Made see-through (or the background color, on an opaque sheet). */
export const SETTLE_CLEAR = 1;
/** Keeps its place and alpha and takes the clean color among its neighbors
 *  (the art pixel in `from`), or, with none, loses its magenta. */
export const SETTLE_DESPILL = 2;
/** Takes the color of its nearest art pixel. */
export const SETTLE_FILL = 4;
/** Marked as unsure; Clean leaves it. */
export const SETTLE_ASK = 5;

export const SETTLE = {
  /** A pixel at or under this luminance is dark (outline, or outline mixed with the key). */
  darkLuma: 90,
  /** Per channel: a pixel this close to an area's commonest color is the same color. */
  flatTol: 16,
  /** An area is flat when this share of it is its commonest color. */
  flatShare: 0.9,
  /** A closed-in speck this small (art pixels), inside shading, takes the color around it, flat or not. */
  speckArt: 2,
  /** A closed-in patch of mixed shades up to this size, inside shading, takes the color around it. */
  speckNoisyArt: 16,
  /** A dark color is the picture's outline when it, with the dark shades within outlineTol (per channel) of it, makes up this share of the art at its outside. */
  outlineShare: 0.05,
  outlineTol: 32,
  /** "Inside shading": this share of the art round it has its commonest color's hue: red less green and blue less green each within shadeTol. */
  shadeShare: 0.75,
  shadeTol: 24,
  /** A bright key pixel where the outline should be is repainted when at least this share of it is the outline's color... */
  repaintShare: 0.2,
  /** ...and it is within this RGB distance of that mix (observed = a F + (1 - a) key). */
  mixOff: 48,
  /** A key color used inside (no outside next to it) by this share of the picture may be the art's own: marked where it reaches the outside, never taken. */
  ownShare: 0.03,
  /** A dark key color covering this share of the picture's edge (its pixels next to the outside) is the art's own: an outline drawn in it. */
  ownEdge: 0.3,
  /** The fill the key comes from. */
  key: [255, 0, 255] as readonly [number, number, number],
  /** A pocket every pixel of which is within this of the key, per channel, is the fill itself; such pixels never count as the art's own colors. */
  pureTol: 24,
  /** "The outline round it": this share of the art it touches is the picture's outline. */
  outlinedBorder: 0.6,
  /** Dark key against art this dark (share) is outline mixed with the key. */
  blendBorder: 0.5,
  /** A pocket "holds" when this share of the other frames has one of its color and shape. */
  steadyShare: 2 / 3,
} as const;

/** A flat outlined pocket's color (0xRRGGBB), size in art pixels and box in art pixels. */
export interface PocketSign {
  color: number;
  art: number;
  w: number;
  h: number;
}

export interface Settled {
  /** One entry per pixel: SETTLE_NONE, _CLEAR, _DESPILL, _FILL or _ASK. */
  kinds: Uint8Array;
  /** For SETTLE_FILL and SETTLE_DESPILL, the art pixel whose color it takes; -1 elsewhere. */
  from: Int32Array;
  clear: number;
  despill: number;
  fill: number;
  ask: number;
  /** Key pixels found but left as the art's own colors (an outline's). */
  own: number;
  /** This picture's pocket signs, for the other frames' judgment. */
  pockets: PocketSign[];
}

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

function samePocket(a: PocketSign, b: PocketSign): boolean {
  const t = SETTLE.flatTol;
  return (
    Math.abs(((a.color >> 16) & 255) - ((b.color >> 16) & 255)) <= t &&
    Math.abs(((a.color >> 8) & 255) - ((b.color >> 8) & 255)) <= t &&
    Math.abs((a.color & 255) - (b.color & 255)) <= t &&
    Math.abs(a.art - b.art) <= Math.max(1, 0.15 * a.art) &&
    Math.abs(a.w - b.w) <= 1 &&
    Math.abs(a.h - b.h) <= 1
  );
}

/** Whether a pocket holds its color and shape across the other frames (or
 *  there are none to tell by). */
function steady(sign: PocketSign, others: readonly (readonly PocketSign[])[]): boolean {
  if (others.length === 0) return true;
  let hit = 0;
  for (const o of others) if (o.some((s) => samePocket(sign, s))) hit++;
  return hit >= SETTLE.steadyShare * others.length;
}

/** Runs steps in one go. */
export function drainSteps<T>(steps: Generator<void, T, void>): T {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** Runs steps in slices: `turn` is awaited after each piece of work (it
 *  gives the page a turn when one is due), and the run ends with null at
 *  the first piece after `stopped` says so. */
export async function stepsInSlices<T>(steps: Generator<void, T, void>, turn: () => Promise<void>, stopped: () => boolean): Promise<T | null> {
  let r = steps.next();
  while (!r.done) {
    await turn();
    if (stopped()) return null;
    r = steps.next();
  }
  return r.value;
}

/** Pixels a whole-picture pass reads between two turns of the page, at
 *  most (a 256 px frame is eight). */
export const PASS_PIXELS = 8192;

/** Pixel reads settling the key areas between two turns of the page, at
 *  most: counted inside an area too, so a big area at a big art pixel is
 *  many pieces (AUDIT S7-M1). Exported for the tests. */
export const PIECE_WORK = PASS_PIXELS;

/**
 * Settles the key pixels `cand` of a W x H RGBA picture (see the top of this
 * file) without changing it. `figure` marks the picture's own pixels (cand
 * among them); `size` is the art pixel, in image pixels; `others` are the
 * pocket signs of the animation's other frames (Settled.pockets of each).
 * With `signsOnly`, it reads only this picture's pocket signs, for the
 * other frames, and decides nothing.
 */
export function settleLeftover(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  found: Uint8Array,
  figure: Uint8Array,
  size = 1,
  others: readonly (readonly PocketSign[])[] = [],
  opts: { signsOnly?: boolean; openChanging?: boolean } = {}
): Settled {
  return drainSteps(settleSteps(px, W, H, found, figure, size, others, opts));
}

/** settleLeftover as steps: it stops after each piece of work, so a caller
 *  can give the page a turn between them (HQ 2026-12-30-069, as CHK-L1). */
export function* settleSteps(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  found: Uint8Array,
  figure: Uint8Array,
  size = 1,
  others: readonly (readonly PocketSign[])[] = [],
  opts: { signsOnly?: boolean; openChanging?: boolean } = {}
): Generator<void, Settled, void> {
  const N = W * H;
  const kinds = new Uint8Array(N);
  const from = new Int32Array(N).fill(-1);
  const out: Settled = { kinds, from, clear: 0, despill: 0, fill: 0, ask: 0, own: 0, pockets: [] };
  if (N === 0 || px.length < N * 4) return out;
  const s = Math.max(1, Math.floor(size));
  const area1 = s * s;
  const colorOf = (q: number) => (px[q * 4] << 16) | (px[q * 4 + 1] << 8) | px[q * 4 + 2];
  const pureAt = (q: number) => Math.abs(px[q * 4] - SETTLE.key[0]) <= SETTLE.pureTol && Math.abs(px[q * 4 + 1] - SETTLE.key[1]) <= SETTLE.pureTol && Math.abs(px[q * 4 + 2] - SETTLE.key[2]) <= SETTLE.pureTol;

  // The art's own colors: a key color the picture uses in quantity.
  // Each area of key pixels in `mask`: per pixel, 1 when its area touches
  // the outside (side by side: a pixel-art outline drawn with diagonal
  // steps still closes it in), 2 when it touches art (other picture pixels,
  // a corner counting). Two key pixels that meet only at a corner join only
  // when a side neighbour they share is key too: key inside a stepped
  // outline does not join a halo outside it through the step (AUDIT S7-H1).
  let work = 0;
  const joins = (mask: Uint8Array, x: number, y: number, nx: number, ny: number) => nx === x || ny === y || mask[y * W + nx] === 1 || mask[ny * W + x] === 1;
  function* areasOf(mask: Uint8Array): Generator<void, Uint8Array, void> {
    const res = new Uint8Array(N);
    const seen0 = new Uint8Array(N);
    for (let first = 0; first < N; first++) {
      if (++work >= PASS_PIXELS) { work = 0; yield; }
      if (mask[first] !== 1 || seen0[first]) continue;
      const area: number[] = [];
      const st0 = [first];
      seen0[first] = 1;
      let flags = 0;
      while (st0.length) {
        if (++work >= PASS_PIXELS) { work = 0; yield; }
        const p = st0.pop() as number;
        area.push(p);
        const x = p % W, y = (p - x) / W;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) flags |= 1;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
            const q = ny * W + nx;
            if (mask[q] === 1) {
              if (!seen0[q] && joins(mask, x, y, nx, ny)) { seen0[q] = 1; st0.push(q); }
            } else if (figure[q] === 1) flags |= 2;
            else if (nx === x || ny === y) flags |= 1;
          }
        }
      }
      for (const p of area) res[p] = flags;
    }
    return res;
  }
  const foundAreas = yield* areasOf(found);
  yield;

  // How far each pixel is from the outside, in 8-way steps (the image's
  // own edge is the outside too): two passes. "Inside" is farther than two
  // art pixels.
  const outDist = new Uint16Array(N);
  for (let p = 0; p < N; p++) outDist[p] = figure[p] === 1 ? 65535 : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : outDist[y * W + x]);
  for (let y = 0; y < H; y++) {
    if ((work += W) >= PASS_PIXELS) { work = 0; yield; }
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (outDist[p] === 0) continue;
      outDist[p] = Math.min(outDist[p], at(x - 1, y) + 1, at(x - 1, y - 1) + 1, at(x, y - 1) + 1, at(x + 1, y - 1) + 1);
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    if ((work += W) >= PASS_PIXELS) { work = 0; yield; }
    for (let x = W - 1; x >= 0; x--) {
      const p = y * W + x;
      if (outDist[p] === 0) continue;
      outDist[p] = Math.min(outDist[p], at(x + 1, y) + 1, at(x + 1, y + 1) + 1, at(x, y + 1) + 1, at(x - 1, y + 1) + 1);
    }
  }
  const inside = new Map<number, number>();
  const onEdge = new Map<number, number>();
  let figureN = 0, edgeN = 0;
  // The picture's edge is read with the pure key set aside, as the rim is
  // below: an outline a key halo hugs is still the edge (AUDIT S7-H2).
  const keyOff = (q: number) => figure[q] !== 1 || (found[q] === 1 && pureAt(q));
  for (let p = 0; p < N; p++) {
    if (++work >= PASS_PIXELS) { work = 0; yield; }
    if (figure[p] !== 1) continue;
    figureN++;
    if (found[p] === 1 && pureAt(p)) continue;
    const x = p % W, y = (p - x) / W;
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1 || keyOff(p - 1) || keyOff(p + 1) || keyOff(p - W) || keyOff(p + W);
    if (edge) edgeN++;
    if (found[p] !== 1) continue;
    const c = colorOf(p);
    if (edge) onEdge.set(c, (onEdge.get(c) ?? 0) + 1);
    if (outDist[p] > 2 * s && foundAreas[p] === 3) inside.set(c, (inside.get(c) ?? 0) + 1);
  }
  yield;
  const ownEdge = new Set<number>();
  const ownInside = new Set<number>();
  for (const [c, n] of onEdge) if (n >= SETTLE.ownEdge * edgeN && luma((c >> 16) & 255, (c >> 8) & 255, c & 255) <= SETTLE.darkLuma) ownEdge.add(c);
  for (const [c, n] of inside) if (n >= SETTLE.ownShare * figureN && !ownEdge.has(c)) ownInside.add(c);
  // Where they reach the outside (research 13: a rim pixel whose color the
  // art uses inside), an outline's color is left; a color used inside is
  // marked, and the rest judges it as art. Closed-in key is judged below.
  const cand = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    if (++work >= PASS_PIXELS) { work = 0; yield; }
    if (found[p] !== 1) continue;
    const reaches = (foundAreas[p] & 1) !== 0;
    if (reaches && ownEdge.has(colorOf(p))) out.own++;
    else if (reaches && ownInside.has(colorOf(p))) {
      kinds[p] = SETTLE_ASK;
      out.ask++;
    } else cand[p] = 1;
  }

  const isArt = (q: number) => figure[q] === 1 && cand[q] !== 1;
  const dark = (q: number) => luma(px[q * 4], px[q * 4 + 1], px[q * 4 + 2]) <= SETTLE.darkLuma;

  // Once the key at the outside is taken away, the art next to it is at the
  // picture's outside too.
  yield;
  const outer = yield* areasOf(cand);
  const outsideAt = (q: number) => figure[q] !== 1 || (outer[q] & 1) !== 0;

  // The picture's outline: the dark colors that make up enough of the art
  // at its outside, with the key there taken away.
  const rimCounts = new Map<number, number>();
  let rim = 0;
  for (let p = 0; p < N; p++) {
    if (++work >= PASS_PIXELS) { work = 0; yield; }
    if (!isArt(p)) continue;
    const x = p % W, y = (p - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || outsideAt(p - 1) || outsideAt(p + 1) || outsideAt(p - W) || outsideAt(p + W)) {
      rim++;
      if (dark(p)) {
        const c = (px[p * 4] << 16) | (px[p * 4 + 1] << 8) | px[p * 4 + 2];
        rimCounts.set(c, (rimCounts.get(c) ?? 0) + 1);
      }
    }
  }
  // Near dark shades pool into one outline color (an outline is often a few
  // near-blacks), most used first.
  const g = SETTLE.outlineTol;
  const near = (c: number, r: number, gg: number, b: number) => Math.abs(r - ((c >> 16) & 255)) <= g && Math.abs(gg - ((c >> 8) & 255)) <= g && Math.abs(b - (c & 255)) <= g;
  const groups: { seed: number; n: number }[] = [];
  for (const [c, n] of [...rimCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    const grp = groups.find((x) => near(x.seed, (c >> 16) & 255, (c >> 8) & 255, c & 255));
    if (grp) grp.n += n;
    else groups.push({ seed: c, n });
  }
  const outline = groups.filter((x) => x.n >= SETTLE.outlineShare * rim).map((x) => x.seed);
  yield;
  const isOutline = (q: number) => dark(q) && outline.some((c) => near(c, px[q * 4], px[q * 4 + 1], px[q * 4 + 2]));
  const t = SETTLE.flatTol;

  // How far each key pixel is, in 8-way steps through key pixels, from art
  // that passes `test` (1 next to it, a corner counting), out to the art
  // pixel; 65535 beyond.
  function* reachFrom(test: (q: number) => boolean): Generator<void, Uint16Array, void> {
    const dist = new Uint16Array(N).fill(65535);
    if (outline.length === 0 && test === isOutline) return dist;
    let front: number[] = [];
    for (let p = 0; p < N; p++) {
      if (++work >= PASS_PIXELS) { work = 0; yield; }
      if (cand[p] !== 1) continue;
      const x = p % W, y = (p - x) / W;
      let hit = false;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1) && !hit; ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const q = ny * W + nx;
          if (q !== p && isArt(q) && test(q)) { hit = true; break; }
        }
      }
      if (hit) {
        dist[p] = 1;
        front.push(p);
      }
    }
    for (let d = 2; d <= s && front.length; d++) {
      const next: number[] = [];
      for (const p of front) {
        if (++work >= PASS_PIXELS) { work = 0; yield; }
        const x = p % W, y = (p - x) / W;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
            const q = ny * W + nx;
            if (cand[q] === 1 && dist[q] === 65535) {
              dist[q] = d;
              next.push(q);
            }
          }
        }
      }
      front = next;
    }
    return dist;
  }
  let toArt: Uint16Array | null = null, toOutline: Uint16Array | null = null;
  /** An extra fringe outside the outline, not the outline itself. */
  const fringe = (p: number) => {
    if (!toArt || !toOutline) { toArt = drainSteps(reachFrom((q) => !isOutline(q))); toOutline = drainSteps(reachFrom(isOutline)); }
    return toArt[p] > s && toOutline[p] <= s;
  };
  const nearArt = (p: number) => { fringe(p); return (toArt as Uint16Array)[p] <= s; };

  /** The clean color for a dark key pixel: among the art within one art
   *  pixel, the commonest outline color, else, in a picture with an
   *  outline, the outline where it goes on past the key mixed into it (the
   *  nearest outline pixel next to the key's own area, within six art
   *  pixels through it), else the commonest color; the nearest pixel of it
   *  (research 13: "preferring dark outline colors"). -1 with no art near. */
  const cleanFor = (p: number): number => {
    const near = cleanWithin(p, s);
    if (near < 0 || isOutline(near) || outline.length === 0) return near;
    const far = areaOutline ? areaOutline.get(p) ?? -1 : -1;
    return far >= 0 ? far : near;
  };
  /** For the area being settled: each key pixel's nearest outline pixel,
   *  reached through the area (8-way) within six art pixels. */
  let areaOutline: Map<number, number> | null = null;
  function* readAreaOutline(area: number[]): Generator<void, void, void> {
    areaOutline = new Map();
    if (outline.length === 0) return;
    const inArea = new Set(area);
    let front: number[] = [];
    for (const p of area) {
      if ((work += 9) >= PIECE_WORK) { work = 0; yield; }
      const x = p % W, y = (p - x) / W;
      let src = -1;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1) && src < 0; ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const q = ny * W + nx;
          if (isArt(q) && isOutline(q)) { src = q; break; }
        }
      }
      if (src >= 0) { areaOutline.set(p, src); front.push(p); }
    }
    for (let d = 1; d < 6 * s && front.length; d++) {
      const next: number[] = [];
      for (const p of front) {
        if ((work += 9) >= PIECE_WORK) { work = 0; yield; }
        const x = p % W, y = (p - x) / W;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
            const q = ny * W + nx;
            if (inArea.has(q) && !areaOutline.has(q)) { areaOutline.set(q, areaOutline.get(p) as number); next.push(q); }
          }
        }
      }
      front = next;
    }
  }
  const cleanWithin = (p: number, r: number): number => {
    const x = p % W, y = (p - x) / W;
    const counts = new Map<number, { n: number; best: number; d: number; line: boolean }>();
    for (let ny = Math.max(0, y - r); ny <= Math.min(H - 1, y + r); ny++) {
      for (let nx = Math.max(0, x - r); nx <= Math.min(W - 1, x + r); nx++) {
        const q = ny * W + nx;
        if (!isArt(q)) continue;
        const c = colorOf(q), d = Math.max(Math.abs(nx - x), Math.abs(ny - y));
        const e = counts.get(c);
        if (!e) counts.set(c, { n: 1, best: q, d, line: isOutline(q) });
        else {
          e.n++;
          if (d < e.d) { e.d = d; e.best = q; }
        }
      }
    }
    let pick: { n: number; best: number; d: number; line: boolean } | null = null;
    for (const e of counts.values()) {
      if (!pick || (e.line && !pick.line) || (e.line === pick.line && (e.n > pick.n || (e.n === pick.n && e.best < pick.best)))) pick = e;
    }
    return pick ? pick.best : -1;
  };
  /** Pixel p as a mix of the key and art pixel f: how much of it is f's
   *  color (0 to 1), and how far it is from that mix (RGB distance). */
  const unmix = (p: number, f: number): { a: number; off: number } => {
    const K = SETTLE.key;
    const o0 = px[p * 4] - K[0], o1 = px[p * 4 + 1] - K[1], o2 = px[p * 4 + 2] - K[2];
    const f0 = px[f * 4] - K[0], f1 = px[f * 4 + 1] - K[1], f2 = px[f * 4 + 2] - K[2];
    const len = f0 * f0 + f1 * f1 + f2 * f2;
    const a = len === 0 ? 0 : Math.min(1, Math.max(0, (o0 * f0 + o1 * f1 + o2 * f2) / len));
    return { a, off: Math.hypot(o0 - a * f0, o1 - a * f1, o2 - a * f2) };
  };
  /** For a bright key pixel where the outline should be: the outline pixel
   *  within two art pixels whose color, mixed with the key, best makes it,
   *  when at least SETTLE.repaintShare of it is that color and the mix is
   *  within SETTLE.mixOff; else -1 (the pixel is mostly key, or no mix of
   *  the outline: a halo beside a light part of the art is not repainted
   *  as that part). */
  const mixedFrom = (p: number): number => {
    const x = p % W, y = (p - x) / W, r = 2 * s;
    let best = -1, bestOff = Infinity, bestD = Infinity;
    const tried = new Set<number>();
    for (let ny = Math.max(0, y - r); ny <= Math.min(H - 1, y + r); ny++) {
      for (let nx = Math.max(0, x - r); nx <= Math.min(W - 1, x + r); nx++) {
        const q = ny * W + nx;
        if (!isArt(q) || !isOutline(q)) continue;
        const c = colorOf(q), d = Math.max(Math.abs(nx - x), Math.abs(ny - y));
        if (tried.has(c) && d >= bestD) continue;
        tried.add(c);
        const m = unmix(p, q);
        if (m.a < SETTLE.repaintShare || m.off > SETTLE.mixOff) continue;
        if (m.off < bestOff - 1e-9 || (Math.abs(m.off - bestOff) <= 1e-9 && d < bestD)) { best = q; bestOff = m.off; bestD = d; }
      }
    }
    return best;
  };
  const repaint = (p: number) => {
    from[p] = cleanFor(p);
  };

  const pureKey = (area: readonly number[]) => area.every(pureAt);

  const set = (p: number, k: number) => {
    kinds[p] = k;
    if (k === SETTLE_CLEAR) out.clear++;
    else if (k === SETTLE_DESPILL) out.despill++;
    else if (k === SETTLE_FILL) out.fill++;
    else if (k === SETTLE_ASK) out.ask++;
  };

  // The fringe test's two distances, read before the areas when any key
  // reaches the outside, a piece each.
  if (!opts.signsOnly && outer.some((f) => (f & 1) !== 0)) {
    toArt = yield* reachFrom((q) => !isOutline(q));
    yield;
    toOutline = yield* reachFrom(isOutline);
    yield;
  }

  const seen = new Uint8Array(N);
  const stack: number[] = [];
  // What one pixel's clean color and one bright pixel's mix read (their
  // windows), for the budget.
  const cleanCost = (2 * s + 1) * (2 * s + 1), mixCost = (4 * s + 1) * (4 * s + 1);
  for (let first = 0; first < N; first++) {
    if (++work >= PIECE_WORK) { work = 0; yield; }
    if (cand[first] !== 1 || seen[first]) continue;
    const area: number[] = [];
    let outside = false;
    let art = false;
    seen[first] = 1;
    stack.push(first);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    while (stack.length) {
      if ((work += 9) >= PIECE_WORK) { work = 0; yield; }
      const p = stack.pop() as number;
      area.push(p);
      const x = p % W, y = (p - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) outside = true;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const q = ny * W + nx;
          if (q === p) continue;
          if (cand[q] === 1) {
            if (!seen[q] && joins(cand, x, y, nx, ny)) {
              seen[q] = 1;
              stack.push(q);
            }
          } else if (figure[q] === 1) art = true;
          else if (nx === x || ny === y) outside = true;
        }
      }
    }
    area.sort((a, b) => a - b);

    if (opts.signsOnly && (!art || outside)) continue;
    if (!art) {
      for (const p of area) set(p, SETTLE_CLEAR);
      continue;
    }
    if (outside) {
      yield* readAreaOutline(area);
      for (const p of area) {
        if (++work >= PIECE_WORK) { work = 0; yield; }
        if (fringe(p)) { set(p, SETTLE_CLEAR); continue; }
        if (dark(p)) { work += cleanCost; repaint(p); set(p, SETTLE_DESPILL); continue; }
        if (outline.length > 0 && nearArt(p)) work += mixCost;
        const f = outline.length > 0 && nearArt(p) ? mixedFrom(p) : -1;
        if (f >= 0) { from[p] = f; set(p, SETTLE_DESPILL); }
        else set(p, SETTLE_CLEAR);
      }
      continue;
    }

    // Closed in by art. What it touches (4-way), its commonest color, its size.
    const border = new Set<number>();
    for (const p of area) {
      if ((work += 8) >= PIECE_WORK) { work = 0; yield; }
      const x = p % W, y = (p - x) / W;
      if (x > 0 && isArt(p - 1)) border.add(p - 1);
      if (x < W - 1 && isArt(p + 1)) border.add(p + 1);
      if (y > 0 && isArt(p - W)) border.add(p - W);
      if (y < H - 1 && isArt(p + W)) border.add(p + W);
    }
    let darkBorder = 0;
    let outlineBorder = 0;
    const borderCounts = new Map<number, number>();
    for (const q of border) {
      if (dark(q)) darkBorder++;
      if (isOutline(q)) outlineBorder++;
      const c = (px[q * 4] << 16) | (px[q * 4 + 1] << 8) | px[q * 4 + 2];
      borderCounts.set(c, (borderCounts.get(c) ?? 0) + 1);
    }
    const darkShare = border.size ? darkBorder / border.size : 0;
    let shade = 0, shadeN = -1;
    for (const [c, n] of borderCounts) if (n > shadeN || (n === shadeN && c < shade)) { shade = c; shadeN = n; }
    let inShade = 0;
    const st = SETTLE.shadeTol;
    const rg = ((shade >> 16) & 255) - ((shade >> 8) & 255), bg = (shade & 255) - ((shade >> 8) & 255);
    for (const q of border) {
      if (Math.abs(px[q * 4] - px[q * 4 + 1] - rg) <= st && Math.abs(px[q * 4 + 2] - px[q * 4 + 1] - bg) <= st) inShade++;
    }
    const shading = border.size > 0 && inShade >= SETTLE.shadeShare * border.size;
    const allDark = area.every(dark);
    const counts = new Map<number, number>();
    for (const p of area) {
      const c = (px[p * 4] << 16) | (px[p * 4 + 1] << 8) | px[p * 4 + 2];
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    let mode = 0, modeN = -1;
    for (const [c, n] of counts) if (n > modeN || (n === modeN && c < mode)) { mode = c; modeN = n; }
    let near = 0;
    for (const p of area) {
      if (Math.abs(px[p * 4] - ((mode >> 16) & 255)) <= t && Math.abs(px[p * 4 + 1] - ((mode >> 8) & 255)) <= t && Math.abs(px[p * 4 + 2] - (mode & 255)) <= t) near++;
    }
    const flat = near >= SETTLE.flatShare * area.length;
    const art1 = area.length / area1;

    const outlined = border.size > 0 && outlineBorder >= SETTLE.outlinedBorder * border.size;
    let kind: 'despill' | 'fill' | 'open' | 'ask';
    if (allDark && darkShare >= SETTLE.blendBorder && art1 <= SETTLE.speckNoisyArt) kind = 'despill';
    else if (flat && (outlined || !shading)) {
      const sign: PocketSign = { color: mode, art: Math.round(art1), w: Math.round((x1 - x0 + 1) / s), h: Math.round((y1 - y0 + 1) / s) };
      out.pockets.push(sign);
      // Only the key itself opens in the editor: a flat cape that sways
      // changes across the frames just as an arm gap does (the bar grid; HQ
      // -128 L4). The card (openChanging), whose pink is far from the
      // start's colors, still opens a pocket the frames show changing,
      // but never a speck of up to SETTLE.speckArt art pixels (AUDIT S7-L4).
      kind = pureKey(area) || (opts.openChanging && art1 > SETTLE.speckArt && !steady(sign, others)) ? 'open' : 'ask';
    } else if (shading && !outlined && (art1 <= SETTLE.speckArt || (!flat && art1 <= SETTLE.speckNoisyArt))) kind = 'fill';
    else kind = 'ask';
    if (opts.signsOnly) continue;

    if (kind === 'open') {
      yield* readAreaOutline(area);
      for (const p of area) {
        if (++work >= PIECE_WORK) { work = 0; yield; }
        if (dark(p)) { work += cleanCost; repaint(p); set(p, SETTLE_DESPILL); } else set(p, SETTLE_CLEAR);
      }
    }
    else if (kind === 'ask') for (const p of area) set(p, SETTLE_ASK);
    else {
      // Each pixel takes its nearest art pixel's color: outward from the
      // art it touches, 4-way, in pixel order.
      const inArea = new Set(area);
      let ring: number[] = [];
      for (const p of area) {
        const x = p % W, y = (p - x) / W;
        const src = [y > 0 ? p - W : -1, x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y < H - 1 ? p + W : -1].find((q) => q >= 0 && isArt(q));
        if (src !== undefined) {
          from[p] = src;
          ring.push(p);
        }
      }
      while (ring.length) {
        const next: number[] = [];
        for (const p of ring) {
          if ((work += 4) >= PIECE_WORK) { work = 0; yield; }
          const x = p % W, y = (p - x) / W;
          for (const q of [y > 0 ? p - W : -1, x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y < H - 1 ? p + W : -1]) {
            if (q >= 0 && inArea.has(q) && from[q] < 0) {
              from[q] = from[p];
              next.push(q);
            }
          }
        }
        ring = next;
      }
      for (const p of area) set(p, kind === 'despill' ? SETTLE_DESPILL : SETTLE_FILL);
    }
  }
  return out;
}

/**
 * Makes a settle's changes in place: a cleared pixel becomes see-through
 * (its color zeroed too, so no key hides under it) or `background` on an
 * opaque sheet; a repainted (SETTLE_DESPILL) one takes its art pixel's color
 * and keeps its alpha, or loses its magenta excess when it has none; a
 * filled one takes its art pixel's color and alpha. Marked pixels are left.
 * Every source is an art pixel no settle changes.
 */
export function applySettled(px: Uint8ClampedArray | Uint8Array, s: Settled, background?: readonly [number, number, number] | null): void {
  drainSteps(applySettledSteps(px, s, background));
}

/** applySettled in steps: a turn of the page every PASS_PIXELS pixels (HQ
 *  2026-12-30-069). */
export function* applySettledSteps(px: Uint8ClampedArray | Uint8Array, s: Settled, background?: readonly [number, number, number] | null): Generator<void, void, void> {
  for (let p = 0; p < s.kinds.length; p++) {
    if (p > 0 && p % PASS_PIXELS === 0) yield;
    const k = s.kinds[p];
    const i = p * 4;
    if (k === SETTLE_CLEAR) {
      if (background) {
        px[i] = background[0];
        px[i + 1] = background[1];
        px[i + 2] = background[2];
        px[i + 3] = 255;
      } else {
        px[i] = 0;
        px[i + 1] = 0;
        px[i + 2] = 0;
        px[i + 3] = 0;
      }
    } else if (k === SETTLE_DESPILL) {
      const j = s.from[p] * 4;
      if (j >= 0) {
        px[i] = px[j];
        px[i + 1] = px[j + 1];
        px[i + 2] = px[j + 2];
        continue;
      }
      const over = Math.min(px[i], px[i + 2]) - px[i + 1];
      if (over > 0) {
        px[i] -= over;
        px[i + 2] -= over;
      }
    } else if (k === SETTLE_FILL) {
      const j = s.from[p] * 4;
      if (j < 0) continue;
      px[i] = px[j];
      px[i + 1] = px[j + 1];
      px[i + 2] = px[j + 2];
      px[i + 3] = px[j + 3];
    }
  }
}
