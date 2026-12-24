/**
 * The project palette, slice P3: snapping new art to it (DESIGN's spec
 * specs/project-palette.md section 2; the plan
 * build/project-palette-3-plan.md). A Create or Animate result, and art
 * sliced on Upload & Slice, can be shown snapped to the project palette,
 * with the original kept for the toggle and for Undo. Snapping is P1's
 * snapPixels: each color to its nearest palette color in OKLab, locked
 * colors kept, see-through pixels untouched, every pixel's alpha kept.
 *
 * The count the person reads, "Snapped to {name}: {n} colors changed.",
 * follows the plan's answer to AUDIT's sweep of main 647c9324, L1:
 * - a solid pixel (alpha 255) comes through every canvas exactly, so a
 *   solid pixel whose color moves always counts;
 * - a half see-through pixel's color can drift by up to ceil(127.5 / alpha)
 *   levels each time a canvas premultiplies it (the import's encode, a PNG
 *   upload, the editor), so it counts only when it moves by more than that.
 *   Drift alone never reads as a change.
 *
 * Pure, so it is tested offline (scripts/snap-new-art-test.mjs).
 */

import type { SavedPalette, StorageLike } from './palettes';
import { projectPaletteIn, readProjectPalette, snapPixels } from './projectPalette';

// ---- Words (DESIGN's spec, section 2) ----
export const TOGGLE_LABEL = 'Project palette';
export const ORIGINAL_LINE = 'Showing the original colors.';
export const SNAP_BUTTON = 'Snap to project palette';
export const UNDO_LABEL = 'Undo';
/** After an .aseprite import (the spec's section 1). */
export const USE_FILE_PALETTE_LABEL = "Use this file's palette as the project palette";
/** When this browser does not keep it (words for DESIGN, build/project-palette-3-words.md). */
export const FILE_PALETTE_NOT_KEPT = 'This browser did not keep the palette.';

/** "Snapped to {name}: {n} colors changed." */
export function snappedLine(paletteName: string, colorsChanged: number): string {
  const n = colorsChanged.toLocaleString('en-US');
  return `Snapped to ${paletteName}: ${n} ${colorsChanged === 1 ? 'color' : 'colors'} changed.`;
}

/** The most a canvas's premultiplied storage can move a channel of a color
 *  at this alpha: none for solid or see-through pixels. */
export function driftBound(alpha: number): number {
  if (alpha <= 0 || alpha >= 255) return 0;
  return Math.ceil(127.5 / alpha);
}

export interface NewArtSnap {
  /** The snapped pixels; the input is left as it was. */
  out: Uint8ClampedArray;
  /** Distinct colors (of the pixels that count) that changed. */
  colorsChanged: number;
  /** Those colors, as 0xRRGGBB, so a sheet's frames can be counted together. */
  changedColors: Set<number>;
  /** Pixels that count as changed. */
  pixelsChanged: number;
}

export function snapNewArt(
  px: Uint8ClampedArray | Uint8Array,
  palette: readonly string[],
  locked: readonly string[] = [],
): NewArtSnap {
  if (palette.length === 0) return { out: new Uint8ClampedArray(px), colorsChanged: 0, pixelsChanged: 0, changedColors: new Set() };
  const out = new Uint8ClampedArray(snapPixels(px, palette, locked).out);
  const colors = new Set<number>();
  let pixelsChanged = 0;
  // Solid pixels first: their colors are exact. Then each half see-through
  // color, softest last, counts only when no counted color lies within the
  // sum of their two drift bounds of it: both stray from the true color by
  // at most their own bound, so one soft-edged or glowing color counts once,
  // in any pixel order (AUDIT 2026-12-22-257 L1, -262 R2-L1). Counted colors
  // are kept in a coarse grid, so each look is a few cells, not every color
  // (R2-L2).
  const half = new Map<number, number>();
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a === 0) continue;
    const bound = driftBound(a);
    const move = Math.max(Math.abs(out[i] - px[i]), Math.abs(out[i + 1] - px[i + 1]), Math.abs(out[i + 2] - px[i + 2]));
    if (move === 0 || move <= bound) continue;
    pixelsChanged++;
    const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    if (a === 255) colors.add(key);
    else half.set(key, Math.max(half.get(key) ?? 0, bound));
  }
  const grid = new Map<number, number[]>();
  const all: number[] = [];
  const cellOf = (r: number, g: number, b: number) => ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
  const place = (key: number, bound: number) => {
    const at = cellOf(key >> 16, (key >> 8) & 255, key & 255);
    const list = grid.get(at);
    if (list) list.push(key, bound);
    else grid.set(at, [key, bound]);
    all.push(key, bound);
  };
  const within = (list: number[], r: number, g: number, b: number, bound: number) => {
    for (let k = 0; k < list.length; k += 2) {
      const c = list[k];
      const d = Math.max(Math.abs((c >> 16) - r), Math.abs(((c >> 8) & 255) - g), Math.abs((c & 255) - b));
      if (d <= bound + list[k + 1]) return true;
    }
    return false;
  };
  for (const key of colors) place(key, 0);
  const near = (key: number, bound: number): boolean => {
    const r = key >> 16, g = (key >> 8) & 255, b = key & 255;
    // Counted colors are never softer than this one (the order below), so
    // the sum of the two bounds is at most twice this one's.
    const reach = 2 * bound;
    const r0 = Math.max(0, r - reach) >> 4, r1 = Math.min(255, r + reach) >> 4;
    const g0 = Math.max(0, g - reach) >> 4, g1 = Math.min(255, g + reach) >> 4;
    const b0 = Math.max(0, b - reach) >> 4, b1 = Math.min(255, b + reach) >> 4;
    // A very soft pixel reaches many cells: then one pass over the counted
    // colors is cheaper.
    if ((r1 - r0 + 1) * (g1 - g0 + 1) * (b1 - b0 + 1) * 4 > all.length) return within(all, r, g, b, bound);
    for (let cr = r0; cr <= r1; cr++)
      for (let cg = g0; cg <= g1; cg++)
        for (let cb = b0; cb <= b1; cb++) {
          const list = grid.get((cr << 8) | (cg << 4) | cb);
          if (list && within(list, r, g, b, bound)) return true;
        }
    return false;
  };
  const soft = [...half].sort((x, y) => x[1] - y[1] || x[0] - y[0]);
  for (const [key, bound] of soft) {
    if (colors.has(key) || near(key, bound)) continue;
    colors.add(key);
    place(key, bound);
  }
  return { out, colorsChanged: colors.size, pixelsChanged, changedColors: colors };
}

// ---- Which palette, and whether new art is offered snapped ----
export interface NewArtSetting {
  /** The project palette, or null for none. */
  palette: SavedPalette | null;
  /** "Snap new art to the project palette". */
  snapNew: boolean;
}

/** The project palette and its snap setting, as this browser keeps them.
 *  Never throws. */
export function newArtSettingIn(storage: StorageLike | null): NewArtSetting {
  return { palette: projectPaletteIn(storage), snapNew: readProjectPalette(storage).snapNew };
}

/** What a result card or an upload offers: nothing without a project palette
 *  (DESIGN 2026-12-21-015), the snap itself with the setting on, and only
 *  the button "Snap to project palette" with it off until it is pressed. */
export function snapOffer(setting: NewArtSetting, pressed: boolean): 'none' | 'button' | 'snap' {
  if (!setting.palette || setting.palette.colors.length === 0) return 'none';
  return setting.snapNew || pressed ? 'snap' : 'button';
}

/** One key per palette and its colors, so a snap made for one palette is
 *  never shown for another; '' for none. */
export function paletteKey(p: Pick<SavedPalette, 'id' | 'colors'> | null): string {
  return p ? `${p.id}:${p.colors.join(',')}` : '';
}

/** Colors changed across several pictures (a sheet's frames), each once. */
export function colorsChangedAcross(sets: Iterable<ReadonlySet<number>>): number {
  const all = new Set<number>();
  for (const set of sets) for (const c of set) all.add(c);
  return all.size;
}
