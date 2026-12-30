/**
 * The editor's Show and Clean leftover background, in every key color
 * (George, Nov 11, 2026: "What if the other tool is unable to do it because
 * it's focused on Megenta? 1 it should be expanded"; HQ 2026-11-11-065 and
 * -068; DESIGN ticket editor-magic-fix, Part 1).
 *
 * The editor's clean saw magenta only (residueCleanup). George's elf came
 * back with bright green specks along her outline, and art is often drawn at
 * more than one image pixel per art pixel, where a 3 px reach finds nothing
 * (BUILD-2 build/magic-fix/scale4-out.txt, Nov 11). So:
 *
 * - Magenta, as before: residueCleanup's color test, its despill of dark
 *   enclosed pixels, and no protected palette (the editor does not know the
 *   character a picture was made from).
 * - Green, blue and cyan: keyResidue's near-pure test, as the /upload clean
 *   finds them, a faint pixel counting when it joins a sure one. Art uses
 *   these colors too (cyan eyes, a blue gem, a 1 px glow: AUDIT four-hue
 *   clean r1 M1), so each is judged as /upload judges a sheet (keyFindings,
 *   across the editor's frames, every key known): a color that sits as a
 *   background leaves it, in many places on the cut edge, a small share of
 *   the picture, is taken whole, on the edge or closed in; one that looks
 *   like part of the art is left alone.
 * - Shape, for all four: a run is leftover when every pixel in it is within
 *   RESIDUE_REACH art pixels of art of another color. The reach is counted
 *   in the picture's art pixels (keyResidue's artPixelRead), so art drawn at
 *   4 image pixels per art pixel is judged as art drawn at 1. A thicker run,
 *   or one that strays from the art, is left whole, except that a magenta
 *   run gives up the pure key the outside reaches when that key hugs the
 *   art, and the rest of it is marked: a key halo touching a flat cape with
 *   no outline of its own (AUDIT S7-R2-M1; HQ 2026-12-30-156).
 *
 * What Clean does to the magenta it finds is leftoverSettle's, the same
 * answer the result card's Clean gives (BUILD-2's knight test, room
 * 2026-12-30-043; HQ 2026-12-30-046): the outline mixed with the key keeps
 * its shape, a speck closed in by the art takes the color around it, a flat
 * pocket with an outline opens when the frames show it changing, small
 * specks just off the art go when the frame has other leftover, and what it
 * cannot tell from art (a trim, a gem) is marked and left.
 *
 * Show marks what Clean changes, and with a dotted outline what it leaves as
 * unsure: both read one scan. Clean is the person's ask, one undo step;
 * nothing here runs on its own.
 *
 * Pure, on RGBA data, so it is tested offline
 * (scripts/editor-leftover-test.mjs).
 */

import { magentaExcess } from './fillCleanup';
import { isResidueColour, scanResidueSteps, OVERLAY_CLEAR, OVERLAY_DESPILL, RESIDUE_CLEAR, RESIDUE_DESPILL, RESIDUE_KEEP, RESIDUE_REACH, type Rgb } from './residueCleanup';
import { applySettledSteps, drainSteps, settleSteps, stepsInSlices, PASS_PIXELS, SETTLE, SETTLE_ASK, SETTLE_FILL, type Settled } from './leftoverSettle';
import { artPixelSize, keyFindings, keyIndexOf, pixelsWord, scanKeyFrame, ART_PIXEL_MAX, KEY_HIGH, KEY_LOW, KEY_NAMES, ROW_IDS, ROW_KEY, type FrameKeyScan, type KeyName } from './keyResidue';
import { leftoverArtPixelReadSteps } from './artPixelAside';

// ---- The words (DESIGN ticket editor-magic-fix, Part 1) ----

export const SHOW_LEFTOVER_LABEL = 'Show leftover background';
export const CLEAN_LEFTOVER_LABEL = 'Clean leftover background';
/** The Clean button's words while a clean takes longer than a blink
 *  (CLEAN_BUSY_MS): HQ 2026-12-30-069; DESIGN sets the final words. */
export const CLEAN_LEFTOVER_BUSY = 'Cleaning…';
/** How long a clean may run before its button says it is working. */
export const CLEAN_BUSY_MS = 200;
/** Said when a clean finds nothing. */
export const NO_LEFTOVER_LINE = 'No leftover background found.';
/** Said after a clean: "Cleaned 23 pixels", with "(2 colors)" when it took
 *  more than one key color. */
export function cleanedLeftoverLine(pixels: number, colors: number): string {
  return colors > 1 ? `Cleaned ${pixelsWord(pixels)} (${colors} colors)` : `Cleaned ${pixelsWord(pixels)}`;
}

/** "green", "green and cyan", "green, blue and cyan". */
function namesOf(keys: readonly KeyName[]): string {
  if (keys.length <= 1) return keys.join('');
  return `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
}

/** Said after a clean that left pink it could not tell from art, marked
 *  with a dotted outline in Show (HQ 2026-12-30-046 pick 4). Modeled on
 *  DESIGN's ticket leftover-on-open, draft 2, section 7; DESIGN sets the
 *  final words. */
export const ASKED_LINE = "Some pink here may be part of your art, so it was left and marked. If it isn't, Erase area takes each patch in one click.";

/**
 * What the toast says after a clean (DESIGN 2026-12-02-061): as before when
 * it left no green, blue or cyan as art and marked no pink; otherwise
 * "Nothing cleaned." or the count, then the colors left, the pink marked,
 * and the way out. A pixel recolored (despilled, or given the color around
 * it) counts as cleaned (DESIGN 2026-12-30-044).
 */
export function cleanToast(pixels: number, colors: number, left: readonly KeyName[], asked = 0): string {
  if (left.length === 0 && asked === 0) return pixels === 0 ? NO_LEFTOVER_LINE : cleanedLeftoverLine(pixels, colors);
  const start = pixels === 0 ? 'Nothing cleaned.' : `${cleanedLeftoverLine(pixels, colors)}.`;
  const parts = [start];
  if (left.length > 0) parts.push(leftKeysLine(left));
  if (asked > 0) parts.push(ASKED_LINE);
  return parts.join(' ');
}

/** The green, blue or cyan a clean left as art (DESIGN 2026-12-02-061):
 *  "The green here looks like part of your art, so it was left. If it
 *  isn't, Erase area takes each speck in one click." */
export function leftKeysLine(left: readonly KeyName[]): string {
  const many = left.length > 1;
  return `The ${namesOf(left)} here ${many ? 'look' : 'looks'} like part of your art, so ${many ? 'they were' : 'it was'} left. If ${many ? "they aren't" : "it isn't"}, Erase area takes each speck in one click.`;
}

/** How long that toast stays when it names a color left or pink marked:
 *  three sentences or more (DESIGN 2026-12-02-061). */
export const LEFT_TOAST_MS = 6000;

// ---- The scan ----

const CYAN = KEY_NAMES.indexOf('cyan');
/** Every key counts as one the page knows: in the editor the person asks for
 *  the clean, so only the shape and the evidence decide (keyFindings). */
const ALL_KEYS: ReadonlySet<KeyName> = new Set(KEY_NAMES);

export interface LeftoverScan {
  width: number;
  height: number;
  /** One entry per pixel: 0, RESIDUE_CLEAR (made transparent),
   *  RESIDUE_DESPILL (dark magenta that loses its magenta), SETTLE_FILL
   *  (takes the color of the art pixel in `from`) or SETTLE_ASK (marked,
   *  left by Clean). */
  kinds: Uint8Array;
  /** For SETTLE_FILL, the art pixel whose color it takes; -1 elsewhere. */
  from: Int32Array;
  /** One entry per pixel a clean changes or marks: 1 + its key's index in
   *  KEY_NAMES; 0 elsewhere. */
  keys: Uint8Array;
  clear: number;
  despill: number;
  /** Pixels that take the color around them. */
  fill: number;
  /** Pink marked as unsure, which Clean leaves. */
  ask: number;
  /** The key colors a clean takes, in KEY_NAMES order. */
  colors: KeyName[];
  /** The green, blue or cyan seen in leftover-shaped runs but left as part
   *  of the art, in KEY_NAMES order: what Clean says it left. */
  left: KeyName[];
  /** Image pixels per art pixel the reach was counted in. */
  artPixel: number;
}

/** Whether any visible pixel is a color the scan looks at: residue magenta
 *  or a key color. Most pictures hold none, and need no more work. */
export function holdsLeftoverColour(px: Uint8ClampedArray | Uint8Array): boolean {
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    if (isResidueColour(px[i], px[i + 1], px[i + 2]) || keyIndexOf(px[i], px[i + 1], px[i + 2]) >= 0) return true;
  }
  return false;
}

/** Whether any visible pixel is green, blue or cyan key: without one, the
 *  key rows find nothing, and their scans are skipped. */
export function holdsGreenBlueCyan(px: Uint8ClampedArray | Uint8Array): boolean {
  // keyIndexOf(r, g, b) > 0, written out (no call per pixel): weak red, and
  // strong green with weak or strong blue, or weak green with strong blue.
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] === 0 || px[i] > KEY_LOW) continue;
    const g = px[i + 1], b = px[i + 2];
    if ((g >= KEY_HIGH && (b <= KEY_LOW || b >= KEY_HIGH)) || (g <= KEY_LOW && b >= KEY_HIGH)) return true;
  }
  return false;
}

/** An art pixel as given, kept to what keyResidue reads (1 to ART_PIXEL_MAX);
 *  the picture's own read when none is given. */
function artPixelOf(px: Uint8ClampedArray | Uint8Array, W: number, H: number, artPixel?: number): number {
  if (artPixel === undefined || !Number.isFinite(artPixel)) return artPixelSize(px, W, H);
  return Math.min(ART_PIXEL_MAX, Math.max(1, Math.floor(artPixel)));
}

/** How far off the art a small speck of magenta may sit and be marked, in
 *  art pixels (Chebyshev): the knight's specks off the cape sit 2 and 3 away. */
export const SPECK_NEAR = 3;

/**
 * The key a kept run holds at the outside (AUDIT S7-R2-M1; HQ
 * 2026-12-30-156). A run of magenta thicker than the reach is kept whole,
 * as art; but where the art's own magenta (a flat cape with no outline of
 * its own) touches a key halo, the halo and the cape are one run, and the
 * halo a person can see stayed, with "Nothing cleaned" said. So, inside
 * each kept run: the pure key (within SETTLE.pureTol of it: nobody draws in
 * the key itself) that the outside reaches through pure key (side by side,
 * or the image's edge; a corner joining only through a side neighbour that
 * is pure key too, as in residueCleanup) is taken, a piece at a time, when
 * every pixel of the piece is within `reach` (8-way, through the piece) of
 * a visible pixel that is not pure key, the cape counting as art: a halo,
 * not a band of the key. The rest of a run that gave a piece is left and
 * marked. Adds the pixels taken to `cand` and the rest to `marks`; returns
 * how many it took.
 */
function* keyOffKeptRuns(px: Uint8ClampedArray | Uint8Array, W: number, H: number, kinds: Uint8Array, reach: number, cand: Uint8Array, marks: Uint8Array): Generator<void, number, void> {
  const N = W * H;
  const K = SETTLE.key, tol = SETTLE.pureTol;
  const pureColor = (q: number) => Math.abs(px[q * 4] - K[0]) <= tol && Math.abs(px[q * 4 + 1] - K[1]) <= tol && Math.abs(px[q * 4 + 2] - K[2]) <= tol;
  const pure = new Uint8Array(N);
  let any = false;
  for (let p = 0; p < N; p++) {
    if (kinds[p] === RESIDUE_KEEP && pureColor(p)) { pure[p] = 1; any = true; }
  }
  if (!any) return 0;
  let work = 0, taken = 0, id = 0;
  const seenRun = new Uint8Array(N), pieceOf = new Int32Array(N), dist = new Uint16Array(N);
  const keptJoin = (x: number, y: number, nx: number, ny: number) => nx === x || ny === y || kinds[y * W + nx] === RESIDUE_KEEP || kinds[ny * W + x] === RESIDUE_KEEP;
  const pureJoin = (x: number, y: number, nx: number, ny: number) => nx === x || ny === y || pure[y * W + nx] === 1 || pure[ny * W + x] === 1;
  const atOutside = (p: number) => {
    const x = p % W, y = (p - x) / W;
    return x === 0 || y === 0 || x === W - 1 || y === H - 1 || px[(p - 1) * 4 + 3] === 0 || px[(p + 1) * 4 + 3] === 0 || px[(p - W) * 4 + 3] === 0 || px[(p + W) * 4 + 3] === 0;
  };
  for (let first = 0; first < N; first++) {
    if (++work >= PASS_PIXELS) { work = 0; yield; }
    if (kinds[first] !== RESIDUE_KEEP || seenRun[first]) continue;
    // The run, and its pure key at the outside.
    const run: number[] = [];
    const seeds: number[] = [];
    const st = [first];
    seenRun[first] = 1;
    while (st.length) {
      if ((work += 9) >= PASS_PIXELS) { work = 0; yield; }
      const p = st.pop() as number;
      run.push(p);
      if (pure[p] && atOutside(p)) seeds.push(p);
      const x = p % W, y = (p - x) / W;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const q = ny * W + nx;
          if (kinds[q] === RESIDUE_KEEP && !seenRun[q] && keptJoin(x, y, nx, ny)) { seenRun[q] = 1; st.push(q); }
        }
      }
    }
    let gave = false;
    for (const seed of seeds) {
      if (pieceOf[seed]) continue;
      // One piece: the pure key reached from this seed.
      const piece: number[] = [];
      const ps = [seed];
      pieceOf[seed] = ++id;
      while (ps.length) {
        if ((work += 9) >= PASS_PIXELS) { work = 0; yield; }
        const p = ps.pop() as number;
        piece.push(p);
        const x = p % W, y = (p - x) / W;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
            const q = ny * W + nx;
            if (pure[q] && !pieceOf[q] && pureJoin(x, y, nx, ny)) { pieceOf[q] = id; ps.push(q); }
          }
        }
      }
      // Within the reach of art that is not the key, through the piece.
      let front: number[] = [];
      for (const p of piece) {
        if ((work += 9) >= PASS_PIXELS) { work = 0; yield; }
        dist[p] = 65535;
        const x = p % W, y = (p - x) / W;
        let hit = false;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1) && !hit; ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
            const q = ny * W + nx;
            if (px[q * 4 + 3] !== 0 && !pureColor(q)) { hit = true; break; }
          }
        }
        if (hit) { dist[p] = 1; front.push(p); }
      }
      let reached = front.length;
      for (let d = 2; d <= reach && front.length; d++) {
        const next: number[] = [];
        for (const p of front) {
          if ((work += 9) >= PASS_PIXELS) { work = 0; yield; }
          const x = p % W, y = (p - x) / W;
          for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
            for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
              const q = ny * W + nx;
              if (pieceOf[q] === id && dist[q] === 65535) { dist[q] = d; next.push(q); reached++; }
            }
          }
        }
        front = next;
      }
      if (reached < piece.length) continue;
      for (const p of piece) { cand[p] = 1; taken++; }
      gave = true;
    }
    if (gave) for (const p of run) if (cand[p] !== 1) marks[p] = 1;
  }
  return taken;
}

/**
 * The magenta a clean considers in a picture, and the picture's own pixels:
 * residueCleanup's runs within reach of the art, its reach in art pixels,
 * and the key a kept run holds at the outside (keyOffKeptRuns), the rest of
 * that run marked; and, when there are any, small specks that touch no art
 * but sit within SPECK_NEAR art pixels of it. Those are marked, never taken:
 * a drawn spark of the same color looks the same, and without the
 * character's start the editor cannot tell them apart (BUILD-2's knight
 * test: a rule that took the specks took 13 of 24 drawn spark pixels too).
 * A frame with no other leftover marks none.
 */
function* magentaCandidates(px: Uint8ClampedArray | Uint8Array, W: number, H: number, size: number): Generator<void, { cand: Uint8Array; marks: Uint8Array; figure: Uint8Array; count: number }, void> {
  const N = W * H;
  const cand = new Uint8Array(N);
  const marks = new Uint8Array(N);
  const figure = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (px[p * 4 + 3] !== 0) figure[p] = 1;
  const m = yield* scanResidueSteps(px, W, H, [], { reach: RESIDUE_REACH * size });
  yield;
  let count = 0;
  for (let p = 0; p < N; p++) {
    if (m.kinds[p] === RESIDUE_CLEAR || m.kinds[p] === RESIDUE_DESPILL) {
      cand[p] = 1;
      count++;
    }
  }
  if (m.keep === 0) return { cand, marks, figure, count };
  count += yield* keyOffKeptRuns(px, W, H, m.kinds, RESIDUE_REACH * size, cand, marks);
  yield;
  if (count === 0) return { cand, marks, figure, count };
  // Kept runs that touch no art: a speck off the figure.
  const seen = new Uint8Array(N);
  const reach = SPECK_NEAR * size;
  const most = SETTLE.speckArt * size * size;
  const keptLeft = (q: number) => m.kinds[q] === RESIDUE_KEEP && cand[q] !== 1 && marks[q] !== 1;
  for (let first = 0; first < N; first++) {
    if (!keptLeft(first) || seen[first]) continue;
    const run: number[] = [];
    const stack = [first];
    seen[first] = 1;
    let art = false;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    while (stack.length) {
      const p = stack.pop() as number;
      run.push(p);
      const x = p % W, y = (p - x) / W;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
          const q = ny * W + nx;
          if (keptLeft(q)) {
            if (!seen[q]) { seen[q] = 1; stack.push(q); }
          } else if (figure[q] === 1) art = true;
        }
      }
    }
    if (art || run.length > most) continue;
    let near = false;
    for (let y = Math.max(0, y0 - reach); y <= Math.min(H - 1, y1 + reach) && !near; y++) {
      for (let x = Math.max(0, x0 - reach); x <= Math.min(W - 1, x1 + reach); x++) {
        const q = y * W + x;
        if (figure[q] === 1 && m.kinds[q] !== RESIDUE_KEEP && cand[q] !== 1) { near = true; break; }
      }
    }
    if (!near) continue;
    for (const p of run) marks[p] = 1;
  }
  return { cand, marks, figure, count };
}

/** The magenta settled for a picture at an art pixel (leftoverSettle), with
 *  the specks off the art, and what a kept run keeps beside the key it gave,
 *  marked. */
function* settleMagentaSteps(px: Uint8ClampedArray | Uint8Array, W: number, H: number, size: number): Generator<void, Settled | null, void> {
  const { cand, marks, figure, count } = yield* magentaCandidates(px, W, H, size);
  yield;
  if (count === 0) return null;
  const settled = yield* settleSteps(px, W, H, cand, figure, size);
  for (let p = 0; p < marks.length; p++) {
    if (!marks[p]) continue;
    settled.kinds[p] = SETTLE_ASK;
    settled.ask++;
  }
  return settled;
}

/**
 * Finds the leftover background in a W x H RGBA picture without changing it:
 * what Show marks and Clean changes. `artPixel` is the picture's (the editor
 * reads it across its frames); without it the picture's own read is used.
 * `others` are the key scans of the animation's other frames at the same art
 * pixel (cachedKeyScan): with the picture's own, the evidence that a green,
 * blue or cyan is a background left behind and not part of the art. A flat
 * pocket inside an outline opens only when it is the key itself: a swaying
 * flat cape changes across the frames as a gap does (HQ -128 L4).
 */
export function scanLeftover(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  artPixel?: number,
  others: Iterable<FrameKeyScan> = []
): LeftoverScan {
  return drainSteps(scanLeftoverSteps(px, W, H, artPixel, others));
}

/** The same in slices (HQ 2026-12-30-069, as CHK-L1): `turn` is awaited
 *  after each piece of work; null once `stopped` says so. */
export function scanLeftoverInSlices(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  artPixel: number | undefined,
  others: Iterable<FrameKeyScan>,
  turn: () => Promise<void>,
  stopped: () => boolean
): Promise<LeftoverScan | null> {
  return stepsInSlices(scanLeftoverSteps(px, W, H, artPixel, others), turn, stopped);
}

function* scanLeftoverSteps(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  artPixel: number | undefined,
  others: Iterable<FrameKeyScan>
): Generator<void, LeftoverScan, void> {
  const N = W * H;
  const kinds = new Uint8Array(N);
  const keys = new Uint8Array(N);
  const from = new Int32Array(N).fill(-1);
  const scan: LeftoverScan = { width: W, height: H, kinds, from, keys, clear: 0, despill: 0, fill: 0, ask: 0, colors: [], left: [], artPixel: 1 };
  if (N === 0 || px.length < N * 4 || !holdsLeftoverColour(px)) return scan;
  const size = artPixelOf(px, W, H, artPixel);
  scan.artPixel = size;
  const taken = new Set<number>();

  // Magenta, by residueCleanup and leftoverSettle, the reach in art pixels.
  const m = yield* settleMagentaSteps(px, W, H, size);
  if (m) {
    for (let p = 0; p < N; p++) {
      const k = m.kinds[p];
      if (k === 0) continue;
      kinds[p] = k;
      keys[p] = 1;
      from[p] = m.from[p];
    }
    scan.clear = m.clear;
    scan.despill = m.despill;
    scan.fill = m.fill;
    scan.ask = m.ask;
    if (m.clear + m.despill + m.fill > 0) taken.add(0);
  }

  yield;
  scan.colors = KEY_NAMES.filter((_, i) => taken.has(i));
  if (!holdsGreenBlueCyan(px)) return scan;
  // Green, blue and cyan, by keyResidue at the same art pixel. Its magenta
  // rows are left to the scan above. A row is taken in this frame when some
  // of its runs here touch the cut edge (a frame that holds it only inside
  // the art keeps it, whatever the other frames hold: AUDIT four-hue clean
  // r2 L1), and the frames show it as leftover, or, when the others hold it
  // in too few places, this frame does on its own.
  const k = scanKeyFrame(px, W, H, size);
  const sheet = new Map<string, FrameKeyScan>([['', k]]);
  let n = 0;
  for (const o of others) sheet.set(String(++n), o);
  const verdict = new Map(keyFindings(sheet, undefined, ALL_KEYS).map((f) => [ROW_IDS.indexOf(f.row), f.art]));
  const own = n === 0 ? verdict : new Map(keyFindings(new Map([['', k]]), undefined, ALL_KEYS).map((f) => [ROW_IDS.indexOf(f.row), f.art]));
  const leftover = new Set<number>();
  const seen = new Set<number>();
  for (let r = 0; r < ROW_IDS.length; r++) {
    if (ROW_KEY[r] === 0 || k.counts[r].edge + k.counts[r].inside === 0) continue;
    seen.add(ROW_KEY[r]);
    const v = verdict.get(r);
    if (k.counts[r].edgeRuns > 0 && (v === null || (v === 'few' && own.get(r) === null))) leftover.add(r);
  }
  for (let p = 0; p < N; p++) {
    const mark = k.marks[p];
    if (mark === 0) continue;
    const key = ROW_KEY[mark - 1];
    if (!leftover.has(mark - 1) || kinds[p] !== 0) continue;
    kinds[p] = RESIDUE_CLEAR;
    keys[p] = key + 1;
    scan.clear++;
    taken.add(key);
  }
  scan.colors = KEY_NAMES.filter((_, i) => taken.has(i));
  scan.left = KEY_NAMES.filter((_, i) => seen.has(i) && !taken.has(i));
  return scan;
}

/** Makes the changes a scan of this picture found, in place (marked pixels
 *  are left). */
export function applyLeftover(px: Uint8ClampedArray | Uint8Array, scan: LeftoverScan): void {
  drainSteps(applyLeftoverSteps(px, scan));
}

/** applyLeftover in steps, a turn of the page every PASS_PIXELS pixels (HQ
 *  2026-12-30-069); true when done. */
export function* applyLeftoverSteps(px: Uint8ClampedArray | Uint8Array, scan: LeftoverScan): Generator<void, true, void> {
  // Pixels that take an art pixel's color first, each from that pixel as it
  // was (leftoverSettle's applySettled).
  const copies = new Uint8Array(scan.kinds.length);
  for (let p = 0; p < scan.kinds.length; p++) {
    if (p > 0 && p % PASS_PIXELS === 0) yield;
    const k = scan.kinds[p];
    if ((k === SETTLE_FILL || k === RESIDUE_DESPILL) && scan.from[p] >= 0) copies[p] = k;
  }
  yield* applySettledSteps(px, { kinds: copies, from: scan.from, clear: 0, despill: 0, fill: 0, ask: 0, own: 0, pockets: [] });
  for (let p = 0, i = 0; p < scan.kinds.length; p++, i += 4) {
    if (p > 0 && p % PASS_PIXELS === 0) yield;
    const k = scan.kinds[p];
    if (copies[p] !== 0) continue;
    if (k === RESIDUE_CLEAR) {
      // Color too, so no key color hides under the transparency.
      px[i] = 0;
      px[i + 1] = 0;
      px[i + 2] = 0;
      px[i + 3] = 0;
    } else if (k === RESIDUE_DESPILL) {
      const excess = magentaExcess(px[i], px[i + 1], px[i + 2]);
      px[i] -= excess;
      px[i + 2] -= excess;
    }
  }
  return true;
}

/**
 * Cleans the leftover background in place and says what changed: pixels
 * made transparent, dark magenta pixels despilled, and how many key colors
 * it took. A second clean changes nothing.
 */
export function cleanLeftover(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  artPixel?: number
): { cleared: number; despilled: number; filled: number; colors: number } {
  const scan = scanLeftover(px, W, H, artPixel);
  if (scan.clear + scan.despill + scan.fill === 0) return { cleared: 0, despilled: 0, filled: 0, colors: 0 };
  applyLeftover(px, scan);
  return { cleared: scan.clear, despilled: scan.despill, filled: scan.fill, colors: scan.colors.length };
}

/** Show's mark for a cyan key that Clean removes: red, cyan's opposite, which
 *  reads as "goes". A cyan mark could not be seen on it, and yellow means
 *  filled in the editor (AUDIT four-hue clean r1 L1; DESIGN 2026-12-02-057). */
export const OVERLAY_CYAN_KEY: Rgb = [0xe8, 0x34, 0x1c];

/** Show's dotted outline round pink a clean leaves as unsure: white and
 *  black in turn, so it reads on a light or a dark picture; a lone pixel
 *  (a speck off the art, on the dark canvas) is white. */
export const OVERLAY_ASK_LIGHT: Rgb = [255, 255, 255];
export const OVERLAY_ASK_DARK: Rgb = [0, 0, 0];

/**
 * Show's layer for a scan, as W x H RGBA: cyan on every pixel a clean makes
 * transparent, red on a cyan key it makes transparent, yellow on every pixel
 * it recolors (despilled, or given the color around it), and a dotted
 * outline (white and black in turn) round pink it leaves as unsure;
 * transparent elsewhere.
 */
export function leftoverOverlay(scan: LeftoverScan): Uint8ClampedArray<ArrayBuffer> {
  const W = scan.width;
  const out = new Uint8ClampedArray(scan.width * scan.height * 4);
  const n = Math.min(scan.kinds.length, scan.width * scan.height);
  const ask = (q: number) => q >= 0 && q < n && scan.kinds[q] === SETTLE_ASK;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const k = scan.kinds[p];
    if (k === 0) continue;
    let c: Rgb;
    if (k === SETTLE_ASK) {
      const x = p % W, y = (p - x) / W;
      const edge = x === 0 || y === 0 || x === W - 1 || y === scan.height - 1 || !ask(p - 1) || !ask(p + 1) || !ask(p - W) || !ask(p + W);
      if (!edge) continue;
      const lone = !ask(p - W) && !ask(p + W) && (x === 0 || !ask(p - 1)) && (x === W - 1 || !ask(p + 1));
      c = lone || (x + y) % 2 === 0 ? OVERLAY_ASK_LIGHT : OVERLAY_ASK_DARK;
    } else c = k === RESIDUE_DESPILL || k === SETTLE_FILL ? OVERLAY_DESPILL : scan.keys[p] === CYAN + 1 ? OVERLAY_CYAN_KEY : OVERLAY_CLEAR;
    out[i] = c[0];
    out[i + 1] = c[1];
    out[i + 2] = c[2];
    out[i + 3] = 255;
  }
  return out;
}

// ---- The art pixel across an editor's frames ----

const reads = new WeakMap<object, { w: number; h: number; read: number | null }>();

/**
 * The art pixel read with the leftover set aside (leftoverArtPixelRead), kept
 * per buffer. For buffers that never change (the editor's committed frames,
 * which every edit replaces rather than writes into), so each is read once
 * however often Show scans.
 */
export function cachedArtPixelRead(px: Uint8ClampedArray, W: number, H: number): number | null {
  return drainSteps(cachedArtPixelReadSteps(px, W, H));
}

/** cachedArtPixelRead as steps (AUDIT S7-M1): the read stops every 8192
 *  pixels; a buffer read before answers at once. */
export function* cachedArtPixelReadSteps(px: Uint8ClampedArray, W: number, H: number): Generator<void, number | null, void> {
  const hit = reads.get(px);
  if (hit && hit.w === W && hit.h === H) return hit.read;
  const read = yield* leftoverArtPixelReadSteps(px, W, H);
  reads.set(px, { w: W, h: H, read });
  return read;
}

const keyScans = new WeakMap<object, Map<string, FrameKeyScan>>();

/**
 * scanKeyFrame at an art pixel, kept per buffer and size, for the same
 * never-changing buffers: an animation's other frames, read once each
 * however often Show scans the frame showing.
 */
export function cachedKeyScan(px: Uint8ClampedArray, W: number, H: number, artPixel: number): FrameKeyScan {
  let bySize = keyScans.get(px);
  if (!bySize) {
    bySize = new Map();
    keyScans.set(px, bySize);
  }
  const at = `${W}x${H}@${artPixel}`;
  let scan = bySize.get(at);
  if (!scan) {
    scan = scanKeyFrame(px, W, H, artPixel);
    bySize.set(at, scan);
  }
  return scan;
}
