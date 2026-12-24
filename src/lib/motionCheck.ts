// The sheet check's "barely moves" (build/sheet-check-plan.md section 5;
// HQ 2026-12-24-032, -059; DESIGN design/sheet-check-words.md): an animation
// whose frames hardly change from frame 1, flagged only for a type that is
// meant to move. Pure: no import, no DOM, no network, so BUILD's result card
// can use it as it is, and the sheet check's grid with it.
//
// The measure: for each frame, the share of figure pixels that differ from
// frame 1 (a pixel that is figure in one and not the other, or a color more
// than `near` away), after the best whole shift of up to `shift` px, so a
// breathing bob is no motion and a limb that moves is. The animation's motion
// is the largest of these. It is flagged when that is under `barelyBelow`.
//
// MOTION below is a first guess, measured on good strips only (BUILD-2's
// private harness, build/harness/sheet-check/): our 10 good moving strips
// (7 walks, 3 attacks) reach 0.41 to 0.91, the 49 moving tags of the CC0
// Aseprite characters 0.33 to 1.00, our 3 real idles 0.21, 0.50 and 0.59,
// painted stills and a 1 px bob 0.00 to 0.03. So it catches a near-still
// strip and can miss a lively idle that came back under a moving type. HQ
// -059: PILOT's fresh runs are measured before it goes on the card.
//
// Never on Idle, Subtle Motion, Crouch, Custom Action, "All frames" or an
// unknown type: an Idle should hardly move, and an unlabelled upload starts
// as Idle (defaultAnimationType), so it is never flagged.

/** An RGBA picture, straight alpha, as a canvas gives it. */
export interface MotionImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export const MOTION = {
  /** The whole-frame shift allowed before pixels count as changed, in px. */
  shift: 1,
  /** RGB distance under which two colors are the same (the result check's). */
  near: 48,
  /** A pixel is figure from this alpha up (the result check's). */
  figureAlpha: 128,
  /** Within this RGB distance of `background`, a pixel is background. */
  backgroundNear: 24,
  /** Flagged when the largest change from frame 1 is under this. */
  barelyBelow: 0.2,
  /** Fewer frames with a figure than this say nothing. */
  minFrames: 3,
  /** More pixels than this, frames times width times height, say nothing
   *  (the work is nine passes over them). */
  maxPixels: 4_194_304,
} as const;

/** The sheet's animation types meant to move: the only ones flagged. */
export const MOVING_TYPES: readonly string[] = ['walk', 'run', 'attack', 'jump', 'destroy', 'death'];

/** An Animate My Character action (the generation style's suffix, as
 *  `any_animation_walking`) as the sheet's type id; a type id is kept. */
export function motionTypeOf(action: string | null | undefined): string | null {
  if (!action) return null;
  const a = action.replace(/^any_animation_/, '');
  const map: Record<string, string> = { walking: 'walk', subtle_motion: 'subtle', custom_action: 'custom' };
  return map[a] ?? a;
}

export interface MotionMeasure {
  /** Each frame's change from frame 1 (0 to 1), in frame order; frames with
   *  no figure are null. */
  fromFirst: (number | null)[];
  /** The largest of them. */
  largest: number;
  /** The frame compared with: the first that has a figure. */
  reference: number;
}

export type BarelyMovesResult =
  | { checked: false; why: 'type' | 'too-few' | 'too-big' }
  | { checked: true; flagged: boolean; measure: MotionMeasure };

type Rgb = readonly [number, number, number];

function maskOf(img: MotionImage, bg: Rgb | null | undefined): Uint8Array {
  const { width: w, height: h, data: d } = img;
  const m = new Uint8Array(w * h);
  const b2 = MOTION.backgroundNear * MOTION.backgroundNear;
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    if (d[i + 3] < MOTION.figureAlpha) continue;
    if (bg) {
      const dr = d[i] - bg[0], dg = d[i + 1] - bg[1], db = d[i + 2] - bg[2];
      if (dr * dr + dg * dg + db * db <= b2) continue;
    }
    m[p] = 1;
  }
  return m;
}

/** The share of figure pixels that differ between a and b, at the best
 *  whole shift of b by up to MOTION.shift px. */
function changeBetween(a: MotionImage, ma: Uint8Array, b: MotionImage, mb: Uint8Array): number {
  const w = a.width, h = a.height, S = MOTION.shift, n2 = MOTION.near * MOTION.near;
  const da = a.data, db = b.data;
  let best = Infinity;
  for (let dy = -S; dy <= S; dy++) {
    for (let dx = -S; dx <= S; dx++) {
      let union = 0, diff = 0;
      for (let y = 0; y < h; y++) {
        const ys = y + dy;
        for (let x = 0; x < w; x++) {
          const p = y * w + x;
          const xs = x + dx;
          const q = ys >= 0 && ys < h && xs >= 0 && xs < w ? ys * w + xs : -1;
          const ia = ma[p], ib = q >= 0 ? mb[q] : 0;
          if (!ia && !ib) continue;
          union++;
          if (ia !== ib) { diff++; continue; }
          const i = p * 4, j = q * 4;
          const r = da[i] - db[j], g = da[i + 1] - db[j + 1], bl = da[i + 2] - db[j + 2];
          if (r * r + g * g + bl * bl > n2) diff++;
        }
      }
      if (union > 0 && diff / union < best) best = diff / union;
    }
  }
  return best === Infinity ? 0 : best;
}

/** Each frame's change from the first frame with a figure; null when fewer
 *  than MOTION.minFrames frames have one, or the frames are too big. */
export function measureMotion(frames: readonly MotionImage[], background?: Rgb | null): MotionMeasure | null {
  if (frames.length === 0) return null;
  const w = frames[0].width, h = frames[0].height;
  if (frames.some((f) => f.width !== w || f.height !== h)) return null;
  if (frames.length * w * h > MOTION.maxPixels) return null;
  const masks = frames.map((f) => maskOf(f, background));
  const has = masks.map((m) => m.some((v) => v === 1));
  if (has.filter(Boolean).length < MOTION.minFrames) return null;
  const reference = has.indexOf(true);
  const fromFirst = frames.map((f, i) => (has[i] ? (i === reference ? 0 : changeBetween(frames[reference], masks[reference], f, masks[i])) : null));
  const largest = Math.max(...fromFirst.map((v) => v ?? 0));
  return { fromFirst, largest, reference };
}

/** "Barely moves" for one animation of the given type (a sheet type id, or
 *  an Animate action through motionTypeOf). */
export function barelyMoves(input: { frames: readonly MotionImage[]; type: string | null; background?: Rgb | null }): BarelyMovesResult {
  const type = motionTypeOf(input.type);
  if (!type || !MOVING_TYPES.includes(type)) return { checked: false, why: 'type' };
  const f = input.frames;
  if (f.length > 0 && f.length * f[0].width * f[0].height > MOTION.maxPixels) return { checked: false, why: 'too-big' };
  const measure = measureMotion(f, input.background);
  if (!measure) return { checked: false, why: 'too-few' };
  return { checked: true, flagged: measure.largest < MOTION.barelyBelow, measure };
}
