/**
 * The project palette, slice P3, in the browser: read the project palette
 * and its snap setting (kept beside the saved palettes), and snap a picture
 * to it. The result card and Upload & Slice use these
 * (build/project-palette-3-plan.md). The snap and its count are pure and
 * tested offline (src/lib/snapNewArt.ts, scripts/snap-new-art-test.mjs).
 *
 * Locked colors are the editor's (ED-16), held with the art being edited;
 * outside the editor none apply, as in the indexed export (slice P2).
 */

import { useEffect, useState } from 'react';
import { PALETTES_KEY } from './palettes';
import { PROJECT_PALETTE_KEY } from './projectPalette';
import { loadImage } from './spriteUtils';
import { newArtSettingIn, snapNewArt, type NewArtSetting } from './snapNewArt';

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The project palette and "Snap new art to the project palette", as this
 *  browser keeps them. Read again when another tab changes them, and when
 *  `readAgain` changes (the card's editor closing, where the Palette panel
 *  may have changed them in this tab). */
export function useNewArtSetting(readAgain: unknown = null): NewArtSetting {
  const [setting, setSetting] = useState<NewArtSetting>({ palette: null, snapNew: true });
  useEffect(() => {
    const read = () => setSetting(newArtSettingIn(browserStorage()));
    read();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === PALETTES_KEY || e.key === PROJECT_PALETTE_KEY) read();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [readAgain]);
  return setting;
}

export interface PictureSnap {
  /** The snapped picture as a PNG data URL (the picture itself when nothing
   *  in it changed). */
  url: string;
  /** For "Snapped to {name}: {n} colors changed." */
  colorsChanged: number;
  /** The colors that changed, as 0xRRGGBB (colorsChangedAcross). */
  changedColors: ReadonlySet<number>;
}

/** Snap a picture to `palette` ('#rrggbb'). Throws when it cannot be read. */
export async function snapPicture(src: string, palette: readonly string[]): Promise<PictureSnap> {
  const img = await loadImage(src);
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || W === 0 || H === 0) throw new Error('snapPicture: no picture');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, W, H);
  const r = snapNewArt(data.data, palette, []);
  let same = true;
  for (let i = 0; i < r.out.length && same; i++) if (r.out[i] !== data.data[i]) same = false;
  if (same) return { url: src, colorsChanged: r.colorsChanged, changedColors: r.changedColors };
  ctx.putImageData(new ImageData(new Uint8ClampedArray(r.out), W, H), 0, 0);
  return { url: canvas.toDataURL('image/png'), colorsChanged: r.colorsChanged, changedColors: r.changedColors };
}
