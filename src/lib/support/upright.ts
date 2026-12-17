/**
 * A screenshot shown upright in the browser (specs/support-inbox.md draft 9,
 * 4.11): the file's own orientation went with its EXIF, so the stored one
 * is applied here, on a canvas, for display only. Nothing is kept.
 */

import { orientationOf } from './client';

/** The picture upright by its stored orientation, as an object URL; the
 *  file's own orientation was dropped with its EXIF (4.11). */
export async function uprightUrl(blob: Blob, orientation: number): Promise<string> {
  const o = orientationOf(orientation);
  if (o.turn === 0 && !o.mirror) return URL.createObjectURL(blob);
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = o.swap ? bitmap.height : bitmap.width;
  canvas.height = o.swap ? bitmap.width : bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return URL.createObjectURL(blob);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((o.turn * Math.PI) / 180);
  if (o.mirror) ctx.scale(-1, 1);
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  bitmap.close();
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  return URL.createObjectURL(out ?? blob);
}
