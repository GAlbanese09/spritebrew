// "Try with a sample" (SB-12; DESIGN design/tickets/reward-receipt-and-sample.md).
// The sample is our own walking wizard, the hero image on the homepage, sliced
// at its grid with one animation, Walk, so Preview plays it and Export
// downloads it at once. A sample is never written to the saved sheet session
// (useSheetSession's snapshot skips it), so a person's own saved sheet and its
// restore banner stay as they were.

import type { SheetSessionState } from '@/lib/sheetSession';
import type { SpriteFrame, SpriteSheet } from '@/lib/types';

export const SAMPLE_WORDS = {
  button: 'Try with a sample',
  hint: 'A walking wizard, ready to slice, preview and export.',
  marker: 'Sample sheet: a walking wizard. Upload your own any time.',
} as const;

export const SAMPLE_SRC = '/hero-wizard-walk.png';
export const SAMPLE_GRID = { columns: 4, rows: 4, frameWidth: 64, frameHeight: 64 } as const;
export const SAMPLE_ANIMATION = { name: 'Walk', type: 'walk', fps: 8 } as const;
export const SAMPLE_ID_PREFIX = 'sample-';

/** True for a sheet that "Try with a sample" loaded. */
export function isSampleSheet(sheet: Pick<SpriteSheet, 'id'> | null | undefined): boolean {
  return !!sheet && sheet.id.startsWith(SAMPLE_ID_PREFIX);
}

/** The sample's frames in reading order, each one cell of its grid. */
export function sampleFrameRects(): { x: number; y: number; width: number; height: number }[] {
  const { columns, rows, frameWidth, frameHeight } = SAMPLE_GRID;
  const rects = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) rects.push({ x: c * frameWidth, y: r * frameHeight, width: frameWidth, height: frameHeight });
  }
  return rects;
}

/** The session the store takes: the sample's sheet and one animation, Walk,
 *  holding every frame in order. */
export function sampleSessionFrom(frames: SpriteFrame[], frameDataUrls: Map<string, string>, stamp: number): SheetSessionState {
  const { columns, rows, frameWidth, frameHeight } = SAMPLE_GRID;
  const spriteSheet: SpriteSheet = {
    id: `${SAMPLE_ID_PREFIX}${stamp}`,
    name: 'sample_wizard_walk',
    sourceImage: SAMPLE_SRC,
    frameWidth,
    frameHeight,
    columns,
    rows,
    totalFrames: frames.length,
    animations: [{ id: 'all-frames', name: 'All Frames', type: 'all', frames, fps: SAMPLE_ANIMATION.fps, loop: true }],
    padding: 0,
  };
  return {
    spriteSheet,
    animations: [{ id: `${SAMPLE_ID_PREFIX}walk-${stamp}`, name: SAMPLE_ANIMATION.name, type: SAMPLE_ANIMATION.type, frames: [...frames], fps: SAMPLE_ANIMATION.fps, loop: true }],
    frameDataUrls,
    currentSheetMetadata: null,
    generationStyle: null,
    // The sample is no one's generation or Gallery item: no AI mark.
    sheetAi: null,
  };
}

/** Slices the sample into a session the store can take as is. Browser only:
 *  it draws on a canvas. */
export async function buildSampleSession(): Promise<SheetSessionState> {
  const { generateFrameId, loadImage, imageToCanvas, extractFrame, frameToDataURL } = await import('@/lib/spriteUtils');
  const source = imageToCanvas(await loadImage(SAMPLE_SRC));
  const frames: SpriteFrame[] = [];
  const urls = new Map<string, string>();
  for (const { x, y, width, height } of sampleFrameRects()) {
    const id = generateFrameId();
    urls.set(id, frameToDataURL(extractFrame(source, x, y, width, height)));
    frames.push({ id, imageData: null, x, y, width, height, duration: 1000 / SAMPLE_ANIMATION.fps });
  }
  return sampleSessionFrom(frames, urls, Date.now());
}
