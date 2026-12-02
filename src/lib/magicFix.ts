/**
 * Magic fix (George, Nov 11, 2026: "A "Magic" tool where i can draw a circle
 * around an area i want fixed and it magically gets fixed. Like for
 * starters, removing all of the green dots."; HQ 2026-11-11-065 and -068;
 * DESIGN ticket editor-magic-fix, Part 2).
 *
 * The person draws a loop; a pixel is inside when its center is (even-odd).
 * Inside the loop only, nothing outside it ever:
 * - Key color (near-pure magenta, green, blue or cyan, keyResidue's test) is
 *   removed, whatever its shape: the loop is the person's say-so. A dull
 *   violet (a loincloth, a seam) is not a key color and stays.
 * - Key color closed in by art (its patch touches no transparent pixel) is
 *   filled instead, each pixel with the color most of its neighbors have,
 *   working inward from the patch's edge, so it leaves no hole. A closed
 *   patch of a color the frames call art (2x2 cyan eyes: what Clean leaves)
 *   is left and counted, and filled only when the person asks (DESIGN
 *   2026-12-02-075).
 * - A tiny detached piece of any color, wholly inside the loop, of at most
 *   SPECK_SHARE of the largest piece of art, never under SPECK_MIN and never
 *   over SPECK_MAX_ART art pixels, is removed. The largest piece never is.
 * - Gaps, transparent areas the art closes in, wholly inside the loop and at
 *   most GAP_MAX_ART art pixels, are counted; they are filled only when the
 *   person asks (a tick that starts off: real art has real gaps, and the
 *   color is a guess). A gap takes the neighbor color closest in hue to the
 *   key color on the picture, as the keying took that art; with no key color
 *   on it, the most common neighbor that is not the darkest (the outline).
 *
 * Pure, on RGBA data: no AI call, no tokens, no upload. Tested offline
 * (scripts/magic-fix-test.mjs).
 */

import { OVERLAY_CLEAR, OVERLAY_DESPILL } from './residueCleanup';
import { OVERLAY_CYAN_KEY } from './editorLeftover';
import { artPixelSize, keyIndexOf, pixelsWord, ART_PIXEL_MAX, KEY_NAMES } from './keyResidue';
import { polygonMask } from './editorSelection';

// ---- The words (DESIGN ticket editor-magic-fix, Part 2) ----

export const MAGIC_FIX_LABEL = 'Magic fix';
/** What the tooltip says after "Magic fix (W)" (DESIGN 2026-12-02-066). */
export const MAGIC_FIX_HINT = 'draw a loop around specks to fix them';
export const MAGIC_FIX_KEY = 'W';
export const MAGIC_FIX_TITLE = `${MAGIC_FIX_LABEL} (${MAGIC_FIX_KEY}): ${MAGIC_FIX_HINT}`;
export const FIX_LABEL = 'Fix';
export const CANCEL_LABEL = 'Cancel';
export const NOTHING_TO_FIX = 'Nothing to fix here.';
const fmt = (n: number) => n.toLocaleString('en-US');
/** The bar: "Fix 23 pixels? 18 removed, 5 filled.", the part that is 0
 *  dropped. */
export function fixBarLine(removed: number, filled: number): string {
  const parts = [removed > 0 ? `${fmt(removed)} removed` : '', filled > 0 ? `${fmt(filled)} filled` : ''].filter(Boolean);
  return `Fix ${pixelsWord(removed + filled)}? ${parts.join(', ')}.`;
}
/** The toast after Fix. */
export const fixedLine = (n: number) => `Fixed ${pixelsWord(n)}`;
/** Said politely when the bar appears. */
export const fixAnnouncement = (n: number) => `${pixelsWord(n)} to fix. Press Fix or Cancel.`;
/** Said after Fix. */
export const fixedAnnouncement = (n: number) => `Fixed ${pixelsWord(n)}.`;
/** The tick under the bar's line when the loop holds holes (transparent
 *  gaps the art closes in); it starts off (HQ 2026-11-11-068 ruling 1).
 *  DESIGN 2026-12-02-069: "hole", and no "Also" when the loop holds nothing
 *  else. */
export function holeTickLine(count: number, pixels: number, also = true): string {
  return `${also ? 'Also fill' : 'Fill'} ${count === 1 ? '1 hole' : `${fmt(count)} holes`} (${pixelsWord(pixels)})`;
}
/** The bar's line for a loop that holds only holes. */
export const NO_SPECKS = 'No specks here.';
/** The tick for closed-in key color the frames call art (DESIGN
 *  2026-12-02-075); it starts off. */
export function artTickLine(count: number, also = true): string {
  return `${also ? 'Also fix' : 'Fix'} ${count === 1 ? '1 spot that looks' : `${fmt(count)} spots that look`} like art`;
}
/** Said politely when a bar appears for a loop that holds only holes and
 *  spots that look like art. */
export function noSpecksAnnouncement(holes: number, spots: number): string {
  const parts = [NO_SPECKS];
  if (holes > 0) parts.push(`${holes === 1 ? '1 hole can' : `${fmt(holes)} holes can`} be filled.`);
  if (spots > 0) parts.push(`${spots === 1 ? '1 spot that looks like art can' : `${fmt(spots)} spots that look like art can`} be fixed.`);
  return parts.join(' ');
}
export const holesAnnouncement = (count: number) => noSpecksAnnouncement(count, 0);
/** The first time Magic fix is chosen on a phone, which has no tooltip. */
export const MAGIC_FIX_PHONE_HINT = 'Draw a loop around specks to fix them.';

// ---- The numbers (HQ 2026-11-11-068) ----

/** A loop holding fewer pixels than this is dropped with no message. */
export const LOOP_MIN = 4;
/** A detached piece is a speck at up to this share of the largest piece... */
export const SPECK_SHARE = 0.001;
/** ...never less than this many art pixels (HQ 2026-12-02-076: the same
 *  art behaves the same at any scale)... */
export const SPECK_MIN = 4;
/** ...nor more than this many art pixels (HQ 2026-12-02-070: on a sheet
 *  with a large connected area, 0.1% of it reached 540 px). */
export const SPECK_MAX_ART = 16;
/** A gap is at most this many art pixels. */
export const GAP_MAX_ART = 64;

export const MAGIC_REMOVE = 1;
export const MAGIC_FILL = 2;

export interface LoopPoint {
  x: number;
  y: number;
}

/**
 * The pixels a loop holds, in a W x H picture: a pixel is inside when its
 * center is inside the polygon the points draw, closed back to the first
 * (even-odd, as Select's free shape: editorSelection's polygonMask).
 */
export function loopMask(points: readonly LoopPoint[], W: number, H: number): { mask: Uint8Array; count: number } {
  if (W <= 0 || H <= 0) return { mask: new Uint8Array(0), count: 0 };
  const mask = polygonMask(W, H, points.map((p) => [p.x, p.y] as const));
  let count = 0;
  for (let p = 0; p < mask.length; p++) if (mask[p]) count++;
  return { mask, count };
}

export interface MagicPlan {
  width: number;
  height: number;
  /** One entry per pixel: 0, MAGIC_REMOVE or MAGIC_FILL. */
  kinds: Uint8Array;
  /** The RGBA a filled pixel takes. */
  fills: Uint8ClampedArray;
  /** 1 + the key's index in KEY_NAMES for a removed key pixel; 0 elsewhere. */
  keys: Uint8Array;
  removed: number;
  filled: number;
  /** Gaps inside the loop, whether or not they are filled. */
  gaps: { count: number; pixels: number };
  /** Closed-in patches of a color the frames call art, inside the loop,
   *  whether or not they are filled. */
  art: { count: number; pixels: number };
}

const HUE_OF_KEY = [300, 120, 240, 180];

function hueOf(r: number, g: number, b: number): number | null {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (max === 0 || d / max < 0.15) return null;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const lumaOf = (c: number) => 0.299 * ((c >>> 24) & 255) + 0.587 * ((c >>> 16) & 255) + 0.114 * ((c >>> 8) & 255);
const packAt = (px: Uint8ClampedArray | Uint8Array, i: number) => ((px[i] << 24) | (px[i + 1] << 16) | (px[i + 2] << 8) | px[i + 3]) >>> 0;

/** The most common value in a list (the first to reach the top on a tie). */
function mostCommon(list: number[]): number | null {
  const counts = new Map<number, number>();
  let best: number | null = null;
  let bestN = 0;
  for (const v of list) {
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > bestN) {
      best = v;
      bestN = n;
    }
  }
  return best;
}

/**
 * What a fix inside `mask` would do to a W x H RGBA picture, without changing
 * it. `artPixel` sizes the speck limits and the gap limit (the picture's
 * own read without it); `fillGaps` fills the gaps it finds; `artKeys` are
 * the key colors (indices into KEY_NAMES) the frames call art, whose closed
 * patches are left unless `fixArt`. Magenta is never one of them.
 */
export function planMagicFix(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  mask: Uint8Array,
  opts: { artPixel?: number; fillGaps?: boolean; artKeys?: ReadonlySet<number>; fixArt?: boolean } = {}
): MagicPlan {
  const N = W * H;
  const kinds = new Uint8Array(N);
  const fills = new Uint8ClampedArray(N * 4);
  const keys = new Uint8Array(N);
  const plan: MagicPlan = { width: W, height: H, kinds, fills, keys, removed: 0, filled: 0, gaps: { count: 0, pixels: 0 }, art: { count: 0, pixels: 0 } };
  if (N === 0 || px.length < N * 4) return plan;
  const visible = (p: number) => px[p * 4 + 3] !== 0;
  const keyAt = (p: number) => (visible(p) ? keyIndexOf(px[p * 4], px[p * 4 + 1], px[p * 4 + 2]) : -1);
  const stack = new Int32Array(N);
  const seen = new Uint8Array(N);

  // 1. Key color inside the loop, in 8-way patches: removed when a patch
  //    touches a transparent pixel or the picture's edge, else filled.
  //    Open or closed is judged on the whole patch, past the loop too, so a
  //    loop drawn along inside a fringe of key color does not read its part
  //    as closed in by art (AUDIT magic-fix r1 M1); only the pixels inside
  //    the loop change.
  const isKey = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (keyAt(p) >= 0) isKey[p] = 1;
  const patch: number[] = [];
  for (let start = 0; start < N; start++) {
    if (!mask[start] || !isKey[start] || seen[start]) continue;
    patch.length = 0;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let open = false;
    let artHue = false;
    while (top > 0) {
      const p = stack[--top];
      if (mask[p]) patch.push(p);
      const hue = keyAt(p);
      if (hue > 0 && opts.artKeys?.has(hue)) artHue = true;
      const x = p % W;
      const y = (p - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) open = true;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const q = ny * W + nx;
          if (!visible(q)) open = true;
          else if (isKey[q] && !seen[q]) {
            seen[q] = 1;
            stack[top++] = q;
          }
        }
      }
    }
    if (open) {
      for (const p of patch) {
        kinds[p] = MAGIC_REMOVE;
        keys[p] = keyAt(p) + 1;
      }
      continue;
    }
    // A closed patch of a color the frames call art: left, unless asked.
    if (artHue) {
      plan.art.count++;
      plan.art.pixels += patch.length;
      if (!opts.fixArt) continue;
    }
    // Filled inward: each layer takes, per pixel, the most common color of
    // its neighbors that are art (not key color) or filled already.
    const done = new Map<number, number>();
    let left = patch.slice();
    while (left.length > 0) {
      const layer: [number, number][] = [];
      const rest: number[] = [];
      for (const p of left) {
        const x = p % W;
        const y = (p - x) / W;
        const around: number[] = [];
        for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
            const q = ny * W + nx;
            if (q === p) continue;
            const f = done.get(q);
            if (f !== undefined) around.push(f);
            else if (visible(q) && keyAt(q) < 0) around.push(packAt(px, q * 4));
          }
        }
        const c = mostCommon(around);
        if (c === null) rest.push(p);
        else layer.push([p, c]);
      }
      if (layer.length === 0) break; // ringed by key color outside the loop: left as it is
      for (const [p, c] of layer) done.set(p, c);
      left = rest;
    }
    for (const [p, c] of done) {
      kinds[p] = MAGIC_FILL;
      fills[p * 4] = (c >>> 24) & 255;
      fills[p * 4 + 1] = (c >>> 16) & 255;
      fills[p * 4 + 2] = (c >>> 8) & 255;
      fills[p * 4 + 3] = c & 255;
    }
  }

  // The picture's art pixel: it sizes the speck cap and the gap limit.
  const size = opts.artPixel !== undefined && Number.isFinite(opts.artPixel) ? Math.min(ART_PIXEL_MAX, Math.max(1, Math.floor(opts.artPixel))) : artPixelSize(px, W, H);

  // 2. Tiny detached pieces of any color, wholly inside the loop.
  seen.fill(0);
  const pieces: { pixels: number[]; inside: boolean }[] = [];
  let largest = 0;
  for (let start = 0; start < N; start++) {
    if (!visible(start) || seen[start]) continue;
    const pixels: number[] = [];
    let inside = true;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const p = stack[--top];
      pixels.push(p);
      if (!mask[p]) inside = false;
      const x = p % W;
      const y = (p - x) / W;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const q = ny * W + nx;
          if (visible(q) && !seen[q]) {
            seen[q] = 1;
            stack[top++] = q;
          }
        }
      }
    }
    largest = Math.max(largest, pixels.length);
    if (inside) pieces.push({ pixels, inside });
  }
  const speck = Math.min(SPECK_MAX_ART * size * size, Math.max(SPECK_MIN * size * size, Math.floor(SPECK_SHARE * largest)));
  for (const piece of pieces) {
    if (piece.pixels.length > speck || piece.pixels.length >= largest) continue;
    for (const p of piece.pixels) {
      kinds[p] = MAGIC_REMOVE;
      keys[p] = keyAt(p) + 1;
    }
  }

  // 3. Gaps: transparent areas (4-way) the art closes in, wholly inside the
  //    loop, at most GAP_MAX_ART art pixels.
  const gapMax = GAP_MAX_ART * size * size;
  seen.fill(0);
  let target: number | null = null;
  if (opts.fillGaps) {
    const byKey = [0, 0, 0, 0];
    for (let p = 0; p < N; p++) {
      const k = keyAt(p);
      if (k >= 0) byKey[k]++;
    }
    const most = byKey.indexOf(Math.max(...byKey));
    target = byKey[most] > 0 ? HUE_OF_KEY[most] : null;
  }
  for (let start = 0; start < N; start++) {
    if (visible(start) || seen[start]) continue;
    const gap: number[] = [];
    let closed = true;
    let inside = true;
    const border: number[] = [];
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const p = stack[--top];
      gap.push(p);
      if (!mask[p]) inside = false;
      const x = p % W;
      const y = (p - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) closed = false;
      const four = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
      for (const q of four) {
        if (q < 0) continue;
        if (!visible(q)) {
          if (!seen[q]) {
            seen[q] = 1;
            stack[top++] = q;
          }
        } else if (keyAt(q) < 0) border.push(packAt(px, q * 4));
      }
    }
    if (!closed || !inside || gap.length > gapMax || border.length === 0) continue;
    plan.gaps.count++;
    plan.gaps.pixels += gap.length;
    if (!opts.fillGaps) continue;
    const colors = [...new Set(border)];
    let color: number;
    if (target !== null) {
      const dist = (c: number) => {
        const h = hueOf((c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255);
        if (h === null) return 360;
        const d = Math.abs(h - (target as number));
        return Math.min(d, 360 - d);
      };
      const often = (c: number) => border.filter((b) => b === c).length;
      color = colors.sort((a, b) => dist(a) - dist(b) || often(b) - often(a))[0];
    } else {
      let pool = border;
      if (colors.length > 1) {
        const darkest = colors.reduce((a, b) => (lumaOf(b) < lumaOf(a) ? b : a));
        pool = border.filter((b) => b !== darkest);
      }
      color = mostCommon(pool) as number;
    }
    for (const p of gap) {
      kinds[p] = MAGIC_FILL;
      fills[p * 4] = (color >>> 24) & 255;
      fills[p * 4 + 1] = (color >>> 16) & 255;
      fills[p * 4 + 2] = (color >>> 8) & 255;
      fills[p * 4 + 3] = color & 255;
    }
  }

  for (let p = 0; p < N; p++) {
    if (kinds[p] === MAGIC_REMOVE) plan.removed++;
    else if (kinds[p] === MAGIC_FILL) plan.filled++;
  }
  return plan;
}

/** Makes a plan's changes, in place. */
export function applyMagicFix(px: Uint8ClampedArray | Uint8Array, plan: MagicPlan): void {
  for (let p = 0, i = 0; p < plan.kinds.length; p++, i += 4) {
    const k = plan.kinds[p];
    if (k === MAGIC_REMOVE) {
      px[i] = 0;
      px[i + 1] = 0;
      px[i + 2] = 0;
      px[i + 3] = 0;
    } else if (k === MAGIC_FILL) {
      px[i] = plan.fills[i];
      px[i + 1] = plan.fills[i + 1];
      px[i + 2] = plan.fills[i + 2];
      px[i + 3] = plan.fills[i + 3];
    }
  }
}

const CYAN = KEY_NAMES.indexOf('cyan');

/**
 * The preview's marks, as W x H RGBA: cyan on a pixel it removes (red on a
 * cyan key, where cyan cannot be seen: DESIGN 2026-12-02-057), yellow on a
 * pixel it fills (the editor's OVERLAY_CLEAR and OVERLAY_DESPILL).
 */
export function magicOverlay(plan: MagicPlan): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(plan.width * plan.height * 4);
  for (let p = 0, i = 0; p < plan.kinds.length; p++, i += 4) {
    const k = plan.kinds[p];
    if (k === 0) continue;
    const c = k === MAGIC_FILL ? OVERLAY_DESPILL : plan.keys[p] === CYAN + 1 ? OVERLAY_CYAN_KEY : OVERLAY_CLEAR;
    out[i] = c[0];
    out[i + 1] = c[1];
    out[i + 2] = c[2];
    out[i + 3] = 255;
  }
  return out;
}
