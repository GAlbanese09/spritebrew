/**
 * Sheet geometry for generated animations. Pure: no React, no store.
 *
 * A generated animation sheet is a grid of square cells read row-major.
 * When the generation is known (result card), the slicer uses the size the
 * request was sent at plus the frame count; when only the image is known
 * (gallery), the size is read from its pixels (src/lib/sheetFrameSize.ts).
 */

export interface SheetGeometry {
  frameW: number;
  frameH: number;
  cols: number;
  rows: number;
  /** Frames to keep, read row-major. Trailing empty cells are dropped. */
  frames: number;
}

export interface SheetGeometryInput {
  imageW: number;
  imageH: number;
  frameSize?: number;
  frameCount?: number;
}

/** The fallback pipeline's fixed cell size when the consumer did not report one. */
export const RESCUE_CELL_SIZE = 64;

const isPositiveInt = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > 0;

export function sheetGeometry({
  imageW,
  imageH,
  frameSize,
  frameCount,
}: SheetGeometryInput): SheetGeometry | null {
  if (!isPositiveInt(imageW) || !isPositiveInt(imageH)) return null;
  const count = isPositiveInt(frameCount) ? frameCount : undefined;

  let size: number;
  if (frameSize !== undefined) {
    if (!isPositiveInt(frameSize)) return null;
    size = frameSize;
  } else if (count !== undefined) {
    const root = Math.sqrt((imageW * imageH) / count);
    if (!Number.isInteger(root)) return null;
    size = root;
  } else {
    return null;
  }

  if (imageW % size !== 0 || imageH % size !== 0) return null;
  const cols = imageW / size;
  const rows = imageH / size;
  const cells = cols * rows;
  // A sheet with fewer cells than the frames it should hold is not that
  // generation (for example a single character left under stale hints).
  if (count !== undefined && cells < count) return null;
  return {
    frameW: size,
    frameH: size,
    cols,
    rows,
    frames: count ?? cells,
  };
}

/**
 * Cell size a finished animate job delivered: the requested size, or on a
 * rescued sheet the consumer's deliveredCellSize, else RESCUE_CELL_SIZE.
 */
export function generatedFrameSize(
  requestedSize: number,
  rescue?: { deliveredCellSize?: number } | null
): number {
  if (!rescue) return requestedSize;
  return isPositiveInt(rescue.deliveredCellSize) ? rescue.deliveredCellSize : RESCUE_CELL_SIZE;
}
