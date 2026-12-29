/**
 * "Face the other way, free" on animation results (DESIGN,
 * design/tickets/g3-strip-mirror.md): every frame turned to face the other
 * way inside its own box, so the frame order and the sheet's layout stay as
 * they are. Mirroring a strip as one picture would also reverse the order of
 * its frames, and a walk would play backwards.
 *
 * For pixel (x, y) inside a frame box of width w, the result is pixel
 * (w - 1 - x, y) of the same box, alpha included; every pixel is a copy of
 * one source pixel, pixels outside the boxes are untouched, and turning a
 * sheet twice gives its bytes back. No tokens, no network call, no Gallery
 * write.
 *
 * The boxes: the frame walk's sheet geometry; for an Animate sheet without
 * a loop, the slicer's rule (the hinted frame size, or the gallery guess);
 * for a text animation, the frame size its style locks.
 *
 * Pure except mirrorFramesX, which takes the browser boundary as an
 * argument, as mirrorX does (scripts/strip-mirror-test.mjs).
 */

import type { PixelImage } from './pixelResize';
import { BROWSER_MIRROR_IO, type MirrorIo } from './mirrorImage';
import { sheetGeometry, type SheetGeometry } from './animationGeometry';
import { resolveStyleRowKey } from './styleRowKey';
import { getStyleById } from './styleRegistry';
import type { ResultKind } from './resultKind';

export interface FrameBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The frames of a sheet geometry, read row-major; trailing empty cells are
 *  left out, as the frame walk leaves them out. */
export function boxesOfGeometry(g: Pick<SheetGeometry, 'frameW' | 'frameH' | 'cols' | 'frames'>): FrameBox[] {
  return Array.from({ length: g.frames }, (_, i) => ({
    x: (i % g.cols) * g.frameW,
    y: Math.floor(i / g.cols) * g.frameH,
    w: g.frameW,
    h: g.frameH,
  }));
}

/** An Animate sheet's boxes by the slicer's rule (SlicerConfig's Auto-detect
 *  for an animate sheet): the size the job was sent at with its frame count.
 *  With no size, no boxes, so nothing is flipped: a size guessed from the
 *  picture's measurements alone cut 256 px frames into quarters (HQ
 *  2026-12-29-077). Null when they do not fit. */
export function animateSheetBoxes(
  imageW: number,
  imageH: number,
  meta: { source?: string; frameSize?: number; frameCount?: number } | null
): FrameBox[] | null {
  const hinted = meta?.source === 'animate' ? meta.frameSize : undefined;
  if (!hinted) return null;
  const g = sheetGeometry({
    imageW,
    imageH,
    frameSize: hinted,
    frameCount: meta?.frameCount,
  });
  return g ? boxesOfGeometry(g) : null;
}

/** A text animation's boxes: the cells of the frame size its style locks
 *  (Small Sprites 32, Custom Animation 64). Null where the size is the
 *  person's to choose (VFX), which the card does not know, or does not fit
 *  the picture. Not the slicer's Auto-detect, which can fall back to 16 px
 *  tiles on a sheet whose frames touch their edges and would scramble every
 *  frame (AUDIT sm-mirror-r1 L2). */
export function lockedFrameBoxes(style: string | null, imageW: number, imageH: number): FrameBox[] | null {
  const mode = style ? getStyleById(style)?.resolutionMode : undefined;
  if (!mode || mode.kind !== 'locked') return null;
  const g = sheetGeometry({ imageW, imageH, frameSize: mode.size });
  return g ? boxesOfGeometry(g) : null;
}

/** Styles whose rows are directions: mirroring would put a left walk in the
 *  row named right, so they get no mirror. */
const DIRECTION_ROWS: ReadonlySet<string> = new Set(['four_angle_walking', 'walking_and_idle', '8_dir_rotation']);

export function rowsAreDirections(style: string): boolean {
  return DIRECTION_ROWS.has(resolveStyleRowKey(style));
}

/** The frame-by-frame mirror: on text animations whose style locks the
 *  frame size (C) and on Animate results (D, E), except where the rows are
 *  directions. Stills (A, B) turn whole. */
export function framesMirrorOffered(kind: ResultKind, style: string | null): boolean {
  if (style === null || rowsAreDirections(style)) return false;
  if (kind === 'C') return getStyleById(style)?.resolutionMode?.kind === 'locked';
  return kind === 'D' || kind === 'E';
}

/** Each box turned inside itself. Never changes the picture it is given. */
export function mirrorFrames(image: PixelImage, boxes: readonly FrameBox[]): PixelImage {
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data);
  for (const b of boxes) {
    // A box that does not lie whole inside the picture is left as it is.
    if (b.x < 0 || b.y < 0 || b.w <= 0 || b.h <= 0 || b.x + b.w > width || b.y + b.h > height) continue;
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = 0; x < b.w; x++) {
        const to = (y * width + b.x + x) * 4;
        const from = (y * width + b.x + (b.w - 1 - x)) * 4;
        out[to] = data[from];
        out[to + 1] = data[from + 1];
        out[to + 2] = data[from + 2];
        out[to + 3] = data[from + 3];
      }
    }
  }
  return { width, height, data: out };
}

/** The sheet in `dataUrl` with each frame turned, as a PNG data URL; null
 *  when `boxesFor` finds no frames in it. */
export async function mirrorFramesX(
  dataUrl: string,
  boxesFor: (image: PixelImage) => readonly FrameBox[] | null,
  io: MirrorIo = BROWSER_MIRROR_IO
): Promise<string | null> {
  const image = await io.decode(dataUrl);
  const boxes = boxesFor(image);
  if (!boxes || boxes.length === 0) return null;
  return io.encode(mirrorFrames(image, boxes));
}
