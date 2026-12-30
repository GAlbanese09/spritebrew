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
 * pixels (8-connected):
 *
 * - **Touching the outside:** bright pixels are cleared. A dark pixel is the
 *   outline mixed with the key, and keeps its alpha and loses the magenta so
 *   the outline keeps its shape, unless it is an extra fringe outside the
 *   outline: within one art pixel (8-way, through key pixels) of the
 *   picture's outline and not of any other art. That fringe goes, and the
 *   outline it stood against is the edge. The outline is the dark colors
 *   (near shades pooled) that make up at least SETTLE.outlineShare of the
 *   art at the picture's outside, the key there taken away; with none, no
 *   fringe is told apart.
 * - **Closed in by art:**
 *   - all dark, against dark art (outline mixed with the key): despilled;
 *   - flat, with the picture's outline round it, or between parts of
 *     different colors
 *     (a gap between an arm and the body, where the key is background seen
 *     through): opens, its dark pixels despilled, but only when the frames
 *     show it changing. One that holds its color and shape in the other
 *     frames, or a picture with no other frames, is something drawn as far
 *     as anyone can tell, and is marked;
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
/** Keeps its alpha and loses its magenta. */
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
  /** For SETTLE_FILL, the art pixel whose color it takes; -1 elsewhere. */
  from: Int32Array;
  clear: number;
  despill: number;
  fill: number;
  ask: number;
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

/**
 * Settles the key pixels `cand` of a W x H RGBA picture (see the top of this
 * file) without changing it. `figure` marks the picture's own pixels (cand
 * among them); `size` is the art pixel, in image pixels; `others` are the
 * pocket signs of the animation's other frames (Settled.pockets of each).
 */
export function settleLeftover(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  cand: Uint8Array,
  figure: Uint8Array,
  size = 1,
  others: readonly (readonly PocketSign[])[] = []
): Settled {
  const N = W * H;
  const kinds = new Uint8Array(N);
  const from = new Int32Array(N).fill(-1);
  const out: Settled = { kinds, from, clear: 0, despill: 0, fill: 0, ask: 0, pockets: [] };
  if (N === 0 || px.length < N * 4) return out;
  const s = Math.max(1, Math.floor(size));
  const area1 = s * s;
  const isArt = (q: number) => figure[q] === 1 && cand[q] !== 1;
  const dark = (q: number) => luma(px[q * 4], px[q * 4 + 1], px[q * 4 + 2]) <= SETTLE.darkLuma;

  // Key pixels in areas that touch the outside: once taken away, the art
  // next to them is at the picture's outside too.
  const outer = new Uint8Array(N);
  {
    const seen0 = new Uint8Array(N);
    for (let first = 0; first < N; first++) {
      if (cand[first] !== 1 || seen0[first]) continue;
      const area: number[] = [];
      const st0 = [first];
      seen0[first] = 1;
      let out0 = false;
      while (st0.length) {
        const p = st0.pop() as number;
        area.push(p);
        const x = p % W, y = (p - x) / W;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) out0 = true;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
            const q = ny * W + nx;
            if (cand[q] === 1) {
              if (!seen0[q]) { seen0[q] = 1; st0.push(q); }
            } else if (figure[q] !== 1) out0 = true;
          }
        }
      }
      if (out0) for (const p of area) outer[p] = 1;
    }
  }
  const outsideAt = (q: number) => figure[q] !== 1 || outer[q] === 1;

  // The picture's outline: the dark colors that make up enough of the art
  // at its outside, with the key there taken away.
  const rimCounts = new Map<number, number>();
  let rim = 0;
  for (let p = 0; p < N; p++) {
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
  const isOutline = (q: number) => dark(q) && outline.some((c) => near(c, px[q * 4], px[q * 4 + 1], px[q * 4 + 2]));
  const t = SETTLE.flatTol;

  // How far each key pixel is, in 8-way steps through key pixels, from art
  // that passes `test` (1 next to it, a corner counting), out to the art
  // pixel; 65535 beyond.
  const reachFrom = (test: (q: number) => boolean): Uint16Array => {
    const dist = new Uint16Array(N).fill(65535);
    if (outline.length === 0 && test === isOutline) return dist;
    let front: number[] = [];
    for (let p = 0; p < N; p++) {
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
  };
  const toArt = reachFrom((q) => !isOutline(q));
  const toOutline = reachFrom(isOutline);
  /** An extra fringe outside the outline, not the outline itself. */
  const fringe = (p: number) => toArt[p] > s && toOutline[p] <= s;

  const set = (p: number, k: number) => {
    kinds[p] = k;
    if (k === SETTLE_CLEAR) out.clear++;
    else if (k === SETTLE_DESPILL) out.despill++;
    else if (k === SETTLE_FILL) out.fill++;
    else if (k === SETTLE_ASK) out.ask++;
  };

  const seen = new Uint8Array(N);
  const stack: number[] = [];
  for (let first = 0; first < N; first++) {
    if (cand[first] !== 1 || seen[first]) continue;
    const area: number[] = [];
    let outside = false;
    let art = false;
    seen[first] = 1;
    stack.push(first);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    while (stack.length) {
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
            if (!seen[q]) {
              seen[q] = 1;
              stack.push(q);
            }
          } else if (figure[q] === 1) art = true;
          else outside = true;
        }
      }
    }
    area.sort((a, b) => a - b);

    if (!art) {
      for (const p of area) set(p, SETTLE_CLEAR);
      continue;
    }
    if (outside) {
      for (const p of area) set(p, dark(p) && !fringe(p) ? SETTLE_DESPILL : SETTLE_CLEAR);
      continue;
    }

    // Closed in by art. What it touches (4-way), its commonest color, its size.
    const border = new Set<number>();
    for (const p of area) {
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
    if (allDark && darkShare >= SETTLE.blendBorder) kind = 'despill';
    else if (flat && (outlined || !shading)) {
      const sign: PocketSign = { color: mode, art: Math.round(art1), w: Math.round((x1 - x0 + 1) / s), h: Math.round((y1 - y0 + 1) / s) };
      out.pockets.push(sign);
      kind = steady(sign, others) ? 'ask' : 'open';
    } else if (shading && !outlined && (art1 <= SETTLE.speckArt || (!flat && art1 <= SETTLE.speckNoisyArt))) kind = 'fill';
    else kind = 'ask';

    if (kind === 'despill') for (const p of area) set(p, SETTLE_DESPILL);
    else if (kind === 'open') for (const p of area) set(p, dark(p) ? SETTLE_DESPILL : SETTLE_CLEAR);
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
      for (const p of area) set(p, SETTLE_FILL);
    }
  }
  return out;
}

/**
 * Makes a settle's changes in place: a cleared pixel becomes see-through
 * (its color zeroed too, so no key hides under it) or `background` on an
 * opaque sheet; a despilled one loses its magenta excess; a filled one takes
 * its art pixel's color and alpha. Marked pixels are left.
 */
export function applySettled(px: Uint8ClampedArray | Uint8Array, s: Settled, background?: readonly [number, number, number] | null): void {
  for (let p = 0; p < s.kinds.length; p++) {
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
