/**
 * White patches of leftover background across an animation's frames (HQ
 * 2026-12-30-042, -050, -084, -086; BUILD-2's knight test and counts,
 * rooms -047, -083, -085): white the background left on the sprite, beside
 * white the person drew (highlights, a white cat, snow, a beard, a drawn
 * slash). Rule R8: what it is sure of is taken, what it cannot tell is
 * marked and left for the person's second press, nothing else is touched.
 * Small white is marked, never taken (HQ 2026-12-30-103, REV-S7-M1): a drawn
 * sparkle is four to nine art pixels and lives for a frame or three, just as
 * leftover does, so size decides.
 *
 * Per frame, a piece is a 4-connected run of white that touches the
 * outside (a see-through pixel or the picture's edge, 4-way).
 * - **Taken** (sure): pure white (each channel 240 or more, within 12);
 *   10 art pixels or more and under 15% of the figure; at least 60% of the
 *   visible pixels it meets are not near-white (white art sits against its
 *   own pale shades); the first frame holds no such white (the picture
 *   opened on the character as given, so later white is not the character);
 *   most of it lies in a hollow of the figure (the figure's closing, the
 *   white left out, 3 art pixels); and most of it was see-through, or next to
 *   it, in the first frame (a slash drawn across the body was the character
 *   there).
 * - **Marked** (unsure): the same read in the near-white band (215 or more,
 *   within 30) with no shades test, where the first frame had no near-white
 *   at or next to it (the picture's white as it opened); and, for pure
 *   white, a piece that fails only the hollow or the see-through test, or
 *   any white while the first frame holds some, unless the first frame had
 *   its own white inside the art at or next to it (a beard). White that
 *   reached the outside in the first frame too stays marked: from the first
 *   frame on, the frames cannot say. Pure white under 10 art pixels is
 *   marked where the sure reading would take or mark it, and, from 3 art
 *   pixels up, wherever the first frame holds no such white and was
 *   see-through at or next to most of it, even alone in its frame. Bits of
 *   one or two art pixels are left (marking them lit up good sheets).
 * - A frame "holds" white when its counted pieces add up to 4 pixels and
 *   0.5% of its figure or more; a lone pixel is never a patch.
 *
 * Sizes are in art pixels: `size` image pixels per art pixel (the editor's
 * art pixel read), so a 256 px frame drawn at 4 px per art pixel reads as a
 * 64 px one. Pure, on RGBA data; in steps (a frame a piece) for the page.
 */

export interface WhiteFrame {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** One frame's answer: 1 where white is taken, 2 where it is marked. */
export type WhiteMarks = Uint8Array;
export const WHITE_TAKE = 1;
export const WHITE_ASK = 2;

export const WHITE = {
  /** Pure white: every channel at least this... */
  pureMin: 240,
  /** ...and within this of each other. */
  pureSpread: 12,
  /** The near-white band (as the ring test reads white). */
  bandMin: 215,
  bandSpread: 30,
  /** A piece over this share of its frame's figure is art (a white figure, a flash). */
  bigShare: 0.15,
  /** A piece under this many art pixels is never a patch. */
  minArt: 3,
  /** A pure piece is taken only from this many art pixels up; under it, it is marked (a drawn sparkle is four to nine). */
  takeMin: 10,
  /** Under takeMin, a pure piece of this many art pixels or more is marked where the clean first frame was see-through there. */
  markMin: 3,
  /** At least this share of what a pure piece meets must not be near-white. */
  againstMin: 0.6,
  /** A frame holds white at this many pixels... */
  holdMin: 4,
  /** ...and this share of its figure. */
  holdShare: 0.005,
  /** The hollow test: the figure's closing, this many art pixels... */
  hollowArt: 3,
  /** ...holding at least this share of the piece. */
  hollowShare: 0.5,
  /** Shares of a piece for the first-frame tests. */
  firstShare: 0.5,
} as const;

const isPure = (r: number, g: number, b: number) => Math.min(r, g, b) >= WHITE.pureMin && Math.max(r, g, b) - Math.min(r, g, b) <= WHITE.pureSpread;
const isBand = (r: number, g: number, b: number) => Math.min(r, g, b) >= WHITE.bandMin && Math.max(r, g, b) - Math.min(r, g, b) <= WHITE.bandSpread;

interface Piece {
  px: number[];
  big: boolean;
  shaded: boolean;
  small: boolean;
  inHollow: boolean;
  overArt: boolean;
  white0: boolean;
  own0: boolean;
}

/** A square dilation (radius r) of a mask, separable: rows, then columns. */
function dilate(m: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const a = new Uint8Array(W * H), b = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let last = -1e9;
    const row = y * W;
    for (let x = 0; x < W; x++) { if (m[row + x]) last = x; if (x - last <= r) a[row + x] = 1; }
    last = 1e9;
    for (let x = W - 1; x >= 0; x--) { if (m[row + x]) last = x; if (last - x <= r) a[row + x] = 1; }
  }
  for (let x = 0; x < W; x++) {
    let last = -1e9;
    for (let y = 0; y < H; y++) { if (a[y * W + x]) last = y; if (y - last <= r) b[y * W + x] = 1; }
    last = 1e9;
    for (let y = H - 1; y >= 0; y--) { if (a[y * W + x]) last = y; if (last - y <= r) b[y * W + x] = 1; }
  }
  return b;
}

/** The closing of a mask is dilate, then erode, radius r; outside the
 *  picture counts as empty. This is its second half: a dilated mask eroded
 *  by the same radius (piecesSteps runs the two halves as steps of their own). */
function erodeGrown(d: Uint8Array, W: number, H: number, r: number): Uint8Array {
  const inv = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) inv[p] = d[p] ? 0 : 1;
  // Erosion as the complement of the dilated complement, with the outside of the picture empty.
  const pad = W + 2 * r, padH = H + 2 * r, big = new Uint8Array(pad * padH).fill(1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) big[(y + r) * pad + x + r] = inv[y * W + x];
  const di = dilate(big, pad, padH, r);
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = di[(y + r) * pad + x + r] ? 0 : 1;
  return out;
}

/** One frame's pieces of white (by `isW`) that touch the outside, with their
 *  tests; in two steps, the closing a step of its own (HQ -086: a frame's
 *  first read, before the page's code is warm, was one long piece). */
function* piecesSteps(f: WhiteFrame, f0: WhiteFrame, own0: Uint8Array, isW: (r: number, g: number, b: number) => boolean, size: number): Generator<void, { pieces: Piece[]; fig: number }, void> {
  const W = f.width, H = f.height, N = W * H, d = f.data, d0 = f0.data;
  const s = Math.max(1, Math.floor(size)), area1 = s * s;
  const white = new Uint8Array(N), rest = new Uint8Array(N);
  let fig = 0;
  for (let p = 0; p < N; p++) {
    if (d[p * 4 + 3] < 128) continue;
    fig++;
    if (isW(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])) white[p] = 1;
    else rest[p] = 1;
  }
  // The closing in two steps of its own, each about a frame's dilation.
  const grown = dilate(rest, W, H, WHITE.hollowArt * s);
  yield;
  const clo = erodeGrown(grown, W, H, WHITE.hollowArt * s);
  yield;
  const outAt = (p: number) => {
    const x = p % W, y = (p - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) return true;
    return d[(p - 1) * 4 + 3] === 0 || d[(p + 1) * 4 + 3] === 0 || d[(p - W) * 4 + 3] === 0 || d[(p + W) * 4 + 3] === 0;
  };
  // Within one art pixel of p in the first frame: something see-through (the
  // picture's edge counts), or near-white.
  const near0 = (p: number, test: (q: number) => boolean, edge: boolean) => {
    const x = p % W, y = (p - x) / W;
    if (edge && (x < s || y < s || x >= W - s || y >= H - s)) return true;
    for (let ny = Math.max(0, y - s); ny <= Math.min(H - 1, y + s); ny++) for (let nx = Math.max(0, x - s); nx <= Math.min(W - 1, x + s); nx++) if (test(ny * W + nx)) return true;
    return false;
  };
  const clear0 = (q: number) => d0[q * 4 + 3] < 128;
  const white0 = (q: number) => d0[q * 4 + 3] >= 128 && isBand(d0[q * 4], d0[q * 4 + 1], d0[q * 4 + 2]);
  const ownAt = (q: number) => own0[q] === 1;
  const seen = new Uint8Array(N), pieces: Piece[] = [];
  const stack: number[] = [];
  for (let first = 0; first < N; first++) {
    if (!white[first] || seen[first]) continue;
    const px: number[] = [];
    let touches = false;
    seen[first] = 1;
    stack.push(first);
    while (stack.length) {
      const p = stack.pop() as number;
      px.push(p);
      if (outAt(p)) touches = true;
      const x = p % W, y = (p - x) / W;
      if (x > 0 && white[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < W - 1 && white[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && white[p - W] && !seen[p - W]) { seen[p - W] = 1; stack.push(p - W); }
      if (y < H - 1 && white[p + W] && !seen[p + W]) { seen[p + W] = 1; stack.push(p + W); }
    }
    if (!touches) continue;
    const inP = new Set(px);
    let nb = 0, dark = 0;
    for (const p of px) {
      const x = p % W, y = (p - x) / W;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
        if (q < 0 || inP.has(q) || d[q * 4 + 3] < 128) continue;
        nb++;
        if (!isBand(d[q * 4], d[q * 4 + 1], d[q * 4 + 2])) dark++;
      }
    }
    let hollow = 0, clear = 0, wh = 0, own = 0;
    for (const p of px) {
      if (clo[p]) hollow++;
      if (near0(p, clear0, true)) clear++;
      if (near0(p, white0, false)) wh++;
      if (near0(p, ownAt, false)) own++;
    }
    pieces.push({
      px,
      big: px.length > WHITE.bigShare * fig,
      small: px.length < WHITE.minArt * area1,
      shaded: (nb ? dark / nb : 0) < WHITE.againstMin,
      inHollow: hollow >= WHITE.hollowShare * px.length,
      overArt: clear < WHITE.firstShare * px.length,
      white0: wh >= WHITE.firstShare * px.length,
      own0: own >= WHITE.firstShare * px.length,
    });
  }
  return { pieces, fig };
}

/** The first frame's own white: near-white that does not reach the outside
 *  (4-way through near-white), so white inside the art; leftover in the
 *  first frame reaches the outside and is not counted as its own. */
function ownWhite(f: WhiteFrame): Uint8Array {
  const W = f.width, H = f.height, N = W * H, d = f.data;
  const band = new Uint8Array(N), out = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (d[p * 4 + 3] >= 128 && isBand(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])) band[p] = 1;
  const stack: number[] = [];
  for (let p = 0; p < N; p++) {
    if (!band[p] || out[p]) continue;
    const x = p % W, y = (p - x) / W;
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1 || d[(p - 1) * 4 + 3] === 0 || d[(p + 1) * 4 + 3] === 0 || d[(p - W) * 4 + 3] === 0 || d[(p + W) * 4 + 3] === 0;
    if (!edge) continue;
    out[p] = 1;
    stack.push(p);
    while (stack.length) {
      const q = stack.pop() as number;
      const qx = q % W, qy = (q - qx) / W;
      for (const r of [qx > 0 ? q - 1 : -1, qx < W - 1 ? q + 1 : -1, qy > 0 ? q - W : -1, qy < H - 1 ? q + W : -1]) if (r >= 0 && band[r] && !out[r]) { out[r] = 1; stack.push(r); }
    }
  }
  const own = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (band[p] && !out[p]) own[p] = 1;
  return own;
}

type Verdict = 'leave' | 'take' | 'ask';

/** Verdicts for every frame under one reading: pure white with the shades test, or the near-white band without it. */
function* readingSteps(frames: readonly WhiteFrame[], size: number, band: boolean, own0: Uint8Array): Generator<void, { pieces: Piece[]; verdict: Verdict[] }[], void> {
  const per: { pieces: Piece[]; holds: boolean }[] = [];
  const s = Math.max(1, Math.floor(size));
  for (const f of frames) {
    const { pieces, fig } = yield* piecesSteps(f, frames[0], own0, band ? isBand : isPure, s);
    const counted = pieces.filter((pc) => !pc.big && !pc.small && (band || !pc.shaded));
    const n = counted.reduce((a, pc) => a + pc.px.length, 0);
    per.push({ pieces, holds: n >= Math.max(WHITE.holdMin, WHITE.holdShare * fig) });
    yield;
  }
  const sure = per.length > 0 && !per[0].holds;
  const area1 = s * s;
  const r8 = (pc: Piece, holds: boolean): Verdict => {
    if (pc.big || pc.small || (!band && pc.shaded) || !holds) return 'leave';
    if (!pc.inHollow || pc.overArt) return 'ask';
    return sure ? 'take' : 'ask';
  };
  return per.map((f) => ({
    pieces: f.pieces,
    verdict: f.pieces.map((pc): Verdict => {
      const v = r8(pc, f.holds);
      if (band || pc.big || pc.px.length >= WHITE.takeMin * area1) return v;
      // Small pure white is marked, never taken (HQ -103). Down to markMin it
      // is marked wherever the clean first frame was see-through there,
      // whatever else its frame holds; smaller bits are left.
      return v !== 'leave' || (sure && !pc.overArt && pc.px.length >= WHITE.markMin * area1) ? 'ask' : 'leave';
    }),
  }));
}

/**
 * The white patches of an animation, in steps (a frame a piece): for each
 * frame, 1 where white is taken and 2 where it is marked (rule R8, above).
 * The frames must share one size; the first frame is the witness.
 */
export function* whitePatchSteps(frames: readonly WhiteFrame[], size = 1): Generator<void, WhiteMarks[], void> {
  if (frames.length === 0) return [];
  const W = frames[0].width, H = frames[0].height;
  if (frames.some((f) => f.width !== W || f.height !== H || f.data.length < W * H * 4)) return frames.map((f) => new Uint8Array(f.width * f.height));
  const own0 = ownWhite(frames[0]);
  yield;
  const pure = yield* readingSteps(frames, size, false, own0);
  const band = yield* readingSteps(frames, size, true, own0);
  return frames.map((f, i) => {
    const m = new Uint8Array(W * H);
    // The band reading marks, never takes, and not where the first frame had
    // near-white at or next to it (the picture's white, as it opened).
    band[i].pieces.forEach((pc, j) => { if (band[i].verdict[j] !== 'leave' && !pc.white0) for (const p of pc.px) m[p] = WHITE_ASK; });
    // The sure reading takes, and marks the rest it found, but not where the
    // first frame had its own white inside the art (a beard); white that
    // reached the outside in the first frame too stays marked.
    pure[i].pieces.forEach((pc, j) => {
      const v = pure[i].verdict[j];
      if (v === 'take') for (const p of pc.px) m[p] = WHITE_TAKE;
      else if (v === 'ask' && !pc.own0) for (const p of pc.px) if (m[p] !== WHITE_TAKE) m[p] = WHITE_ASK;
    });
    return m;
  });
}

/** whitePatchSteps in one go. */
export function whitePatches(frames: readonly WhiteFrame[], size = 1): WhiteMarks[] {
  const it = whitePatchSteps(frames, size);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}
