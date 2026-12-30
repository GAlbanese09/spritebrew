/**
 * The art pixel of a picture that may still hold leftover background
 * (AUDIT S7-M2): key-colored and near-white pixels are read as see-through,
 * so a fringe finer than the art pixel (common in AI output) does not make a
 * 2 px art pixel read as 1. The larger of that read and the plain one, so it
 * never reads finer than before. What the editor's Clean, Show marks and the
 * result card's clean count sizes in.
 */
import { artPixelReadSteps, keyIndexOf } from './keyResidue';
import { isResidueColour } from './residueCleanup';
import { WHITE } from './whitePatches';

/** Whether a pixel is one the leftover could be: residue magenta, a key color, or near-white. */
function asideAt(r: number, g: number, b: number): boolean {
  if (isResidueColour(r, g, b) || keyIndexOf(r, g, b) >= 0) return true;
  return Math.min(r, g, b) >= WHITE.bandMin && Math.max(r, g, b) - Math.min(r, g, b) <= WHITE.bandSpread;
}

export function leftoverArtPixelRead(px: Uint8ClampedArray | Uint8Array, W: number, H: number): number | null {
  const it = leftoverArtPixelReadSteps(px, W, H);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** leftoverArtPixelRead as steps, a turn due after every 8192 pixels (AUDIT S7-M1). */
export function* leftoverArtPixelReadSteps(px: Uint8ClampedArray | Uint8Array, W: number, H: number): Generator<void, number | null, void> {
  const plain = yield* artPixelReadSteps(px, W, H);
  const N = W * H;
  if (N <= 0 || px.length < N * 4) return plain;
  yield;
  let masked: Uint8ClampedArray | null = null;
  for (let p = 0; p < N; p++) {
    if (p > 0 && p % 8192 === 0) yield;
    const i = p * 4;
    if (px[i + 3] === 0 || !asideAt(px[i], px[i + 1], px[i + 2])) continue;
    if (!masked) masked = new Uint8ClampedArray(px);
    masked[i] = 0;
    masked[i + 1] = 0;
    masked[i + 2] = 0;
    masked[i + 3] = 0;
  }
  if (!masked) return plain;
  yield;
  const aside = yield* artPixelReadSteps(masked, W, H);
  if (plain === null) return aside;
  if (aside === null) return plain;
  return Math.max(plain, aside);
}
