/**
 * Lays an Aseprite import's frames out on the sheet and encodes the sheet
 * and each frame as PNGs (S2; AUDIT 2026-12-21-010, M1). It runs in the
 * import's Worker, inside the page's limit, so the page receives finished
 * images. The canvases and the data URL reader are passed in, so tests can
 * stand in for them.
 */

import type { ImportPlan } from './asepriteImport';

/** What the encoder needs of an OffscreenCanvas. */
export interface EncodeCanvas {
  getContext(kind: '2d'): { putImageData(image: ImageData, x: number, y: number): void } | null;
  convertToBlob(options: { type: string }): Promise<Blob>;
}

export async function encodeImport(
  pixels: Uint8ClampedArray[],
  plan: ImportPlan,
  makeCanvas: (w: number, h: number) => EncodeCanvas,
  toDataUrl: (blob: Blob) => string,
): Promise<{ sheet: Blob; frameUrls: string[] }> {
  const W = plan.frameWidth;
  const H = plan.frameHeight;
  const sheet = makeCanvas(plan.columns * W, plan.rows * H);
  const frame = makeCanvas(W, H);
  const sheetCtx = sheet.getContext('2d');
  const frameCtx = frame.getContext('2d');
  if (!sheetCtx || !frameCtx) throw new Error('no 2d context');
  const frameUrls: string[] = [];
  for (let i = 0; i < pixels.length; i++) {
    const image = new ImageData(pixels[i] as Uint8ClampedArray<ArrayBuffer>, W, H);
    sheetCtx.putImageData(image, plan.frames[i].x, plan.frames[i].y);
    // The image covers the whole frame canvas, so nothing earlier shows through.
    frameCtx.putImageData(image, 0, 0);
    frameUrls.push(toDataUrl(await frame.convertToBlob({ type: 'image/png' })));
  }
  return { sheet: await sheet.convertToBlob({ type: 'image/png' }), frameUrls };
}
