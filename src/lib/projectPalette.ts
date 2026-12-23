/**
 * The project palette, slice P1 (HQ room 2026-12-21-009 and -012; DESIGN's
 * spec specs/project-palette.md, sections 1 to 3).
 *
 * One saved palette (src/lib/palettes.ts) is chosen as the project palette.
 * Which one, and whether new art is offered snapped to it, are kept in this
 * browser beside the saved palettes. Changing or clearing it never changes
 * art by itself.
 *
 * Snapping is the editor's "Reduce to palette" (src/lib/paletteRemap.ts):
 * each color to its nearest palette color in OKLab, locked colors kept,
 * see-through pixels untouched, each pixel's own alpha kept. Every surface
 * that snaps uses snapPixels, so the same color lands on the same color
 * everywhere. The off-palette count is what the editor's flag and the export
 * prompt show. Pure, so it is tested offline (scripts/project-palette-test.mjs).
 */

import { applyMapping, keyOf, nearestMapping, type ColorKey } from './paletteRemap';
import { addPalette, newPaletteId, readPalettes, writePalettes, type SavedPalette, type StorageLike } from './palettes';

// ---- Words (DESIGN's spec, section 1) ----
export const USE_AS_PROJECT_LABEL = 'Use as project palette';
export const STOP_PROJECT_LABEL = 'Stop using as project palette';
export const SNAP_SETTING_LABEL = 'Snap new art to the project palette';
export const NO_PROJECT_PALETTE = 'No project palette';

/** The Palette panel's heading when a project palette is set. */
export function projectHeading(p: Pick<SavedPalette, 'name' | 'colors'> | null): string {
  if (!p) return NO_PROJECT_PALETTE;
  const n = p.colors.length;
  return `Project palette: ${p.name} \u00b7 ${n} ${n === 1 ? 'color' : 'colors'}`;
}

// ---- Which palette, and the setting, in this browser ----
export const PROJECT_PALETTE_KEY = 'spritebrew_project_palette';

export interface ProjectPaletteSetting {
  /** The saved palette's id, or null for none. */
  id: string | null;
  /** "Snap new art to the project palette": on unless the person turned it off. */
  snapNew: boolean;
}

const UNSET: ProjectPaletteSetting = { id: null, snapNew: true };

/** The stored setting; unset when there is none, it cannot be read, or it is
 *  not one this version wrote. Never throws. */
export function readProjectPalette(storage: StorageLike | null): ProjectPaletteSetting {
  let raw: string | null = null;
  try {
    raw = storage ? storage.getItem(PROJECT_PALETTE_KEY) : null;
  } catch {
    return { ...UNSET };
  }
  if (!raw) return { ...UNSET };
  try {
    const d = JSON.parse(raw);
    if (!d || d.v !== 1) return { ...UNSET };
    return {
      id: typeof d.id === 'string' && d.id ? d.id : null,
      snapNew: typeof d.snapNew === 'boolean' ? d.snapNew : true,
    };
  } catch {
    return { ...UNSET };
  }
}

/** Keep the setting; false when this browser does not keep it. Never throws. */
export function writeProjectPalette(storage: StorageLike | null, s: ProjectPaletteSetting): boolean {
  try {
    if (!storage) return false;
    storage.setItem(PROJECT_PALETTE_KEY, JSON.stringify({ v: 1, id: s.id, snapNew: s.snapNew }));
    return true;
  } catch {
    return false;
  }
}

/** The project palette: the saved palette with the setting's id, or null when
 *  none is set or that palette was deleted. */
export function resolveProjectPalette(s: ProjectPaletteSetting, palettes: readonly SavedPalette[]): SavedPalette | null {
  if (!s.id) return null;
  return palettes.find((p) => p.id === s.id) ?? null;
}

/** The project palette this browser keeps, or null for none (unset, removed,
 *  or storage that cannot be read). The export page reads it (slice P2).
 *  Never throws. */
export function projectPaletteIn(storage: StorageLike | null): SavedPalette | null {
  try {
    return resolveProjectPalette(readProjectPalette(storage), readPalettes(storage));
  } catch {
    return null;
  }
}

/** "Stop using as project palette": no project palette, the setting kept. */
export function stopProjectPalette(s: ProjectPaletteSetting): ProjectPaletteSetting {
  return { ...s, id: null };
}

/** "Use this file's palette as the project palette" (slice P3): keep the
 *  colors as a saved palette named for the file, and make it the project
 *  palette, the snap setting kept. The palette, or null when there are no
 *  colors or this browser did not keep it. Never throws. */
export function adoptAsProjectPalette(storage: StorageLike | null, name: string, colors: readonly string[]): SavedPalette | null {
  if (colors.length === 0) return null;
  try {
    const now = readPalettes(storage);
    const id = newPaletteId();
    const next = addPalette(now, name, [...colors], id);
    if (next === now) return null;
    if (!writePalettes(storage, next)) return null;
    if (!writeProjectPalette(storage, { ...readProjectPalette(storage), id })) return null;
    return next.find((p) => p.id === id) ?? null;
  } catch {
    return null;
  }
}

// ---- Snapping and the off-palette count ----
function keyOfHex(hex: string): ColorKey | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  return m ? parseInt(m[1], 16) : null;
}
function rgbOfHex(hex: string): [number, number, number] | null {
  const k = keyOfHex(hex);
  return k === null ? null : [(k >> 16) & 255, (k >> 8) & 255, k & 255];
}
/** The distinct colors of the pixels that are not see-through. */
function opaqueColors(px: Uint8ClampedArray | Uint8Array): ColorKey[] {
  const seen = new Set<ColorKey>();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] !== 0) seen.add(keyOf(px[i], px[i + 1], px[i + 2]));
  }
  return [...seen];
}

export interface SnapResult {
  /** A new buffer; the input is not changed. */
  out: Uint8ClampedArray;
  /** Pixels whose color changed. */
  changed: number;
  /** Colors (in the art) that changed, for "{n} colors changed". */
  colorsChanged: number;
}

/** Snap RGBA pixels to `palette` (#rrggbb): each color to its nearest palette
 *  color in OKLab; colors in `locked` keep themselves; see-through pixels are
 *  untouched and each pixel keeps its own alpha. An empty palette changes
 *  nothing. */
export function snapPixels(
  px: Uint8ClampedArray | Uint8Array,
  palette: readonly string[],
  locked: readonly string[],
): SnapResult {
  const pal = palette.map(rgbOfHex).filter((c): c is [number, number, number] => c !== null);
  const lockedKeys = new Set(locked.map(keyOfHex).filter((k): k is ColorKey => k !== null));
  const colors = opaqueColors(px);
  const mapping = nearestMapping(colors, pal, lockedKeys);
  const { out, changed } = applyMapping(px, mapping);
  let colorsChanged = 0;
  for (const [from, to] of mapping) if (from !== to) colorsChanged++;
  return { out, changed, colorsChanged };
}

export interface OffPalette {
  /** Pixels, not see-through, whose color is not in the palette. */
  pixels: number;
  /** Distinct such colors. */
  colors: number;
  /** One byte a pixel: 1 for each pixel counted. */
  mask: Uint8Array;
}

/** The pixels and colors outside `palette` (#rrggbb), see-through pixels not
 *  counted, with a mask of exactly those pixels for "Show them". */
export function offPalette(px: Uint8ClampedArray | Uint8Array, palette: readonly string[]): OffPalette {
  const inPalette = new Set(palette.map(keyOfHex).filter((k): k is ColorKey => k !== null));
  const n = px.length >> 2;
  const mask = new Uint8Array(n);
  const colors = new Set<ColorKey>();
  let pixels = 0;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (px[i + 3] === 0) continue;
    const k = keyOf(px[i], px[i + 1], px[i + 2]);
    if (inPalette.has(k)) continue;
    mask[p] = 1;
    pixels++;
    colors.add(k);
  }
  return { pixels, colors: colors.size, mask };
}

// ---- The editor's part (slice P4; DESIGN's spec, sections 2 and 3) ----

export const SHOW_OFF_PALETTE_LABEL = 'Show them';
export const PREVIEW_SNAP_LABEL = 'Preview snap';
export const NOT_NOW_LABEL = 'Not now';

const pixelsOf = (n: number) => (n === 1 ? '1 pixel' : `${n} pixels`);
const colorsOf = (n: number) => (n === 1 ? '1 color' : `${n} colors`);

/** The editor's flag: "12 pixels in 3 colors are outside the project
 *  palette." The verb follows the pixels. */
export function offPaletteLine(pixels: number, colors: number): string {
  return `${pixelsOf(pixels)} in ${colorsOf(colors)} ${pixels === 1 ? 'is' : 'are'} outside the project palette.`;
}

/** The offer on opening art: "This art has 9 colors outside your project
 *  palette. Snap them?" */
export function snapOfferLine(colors: number): string {
  return `This art has ${colorsOf(colors)} outside your project palette. Snap ${colors === 1 ? 'it' : 'them'}?`;
}

/** The colors outside `palette`, counted once across every frame given
 *  (each RGBA, as Save writes it); see-through pixels are not counted. */
export function offPaletteColorsIn(frames: readonly (Uint8ClampedArray | Uint8Array)[], palette: readonly string[]): number {
  const inPalette = new Set(palette.map(keyOfHex).filter((k): k is ColorKey => k !== null));
  const out = new Set<ColorKey>();
  for (const px of frames) {
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      const k = keyOf(px[i], px[i + 1], px[i + 2]);
      if (!inPalette.has(k)) out.add(k);
    }
  }
  return out.size;
}

/** "Show them": cyan marks over the counted pixels, clear elsewhere (Show
 *  leftover background marks in magenta, so the two read apart). */
export const OFF_PALETTE_MARK: readonly [number, number, number, number] = [0, 229, 255, 220];
export function offPaletteOverlay(mask: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(mask.length * 4);
  for (let p = 0; p < mask.length; p++) if (mask[p]) out.set(OFF_PALETTE_MARK, p * 4);
  return out;
}

/** The swatches while drawing: colors that are in the project palette first,
 *  in its order, then the rest as they were. No color is added or lost. */
export function projectColorsFirst(colors: readonly string[], project: readonly string[] | null): string[] {
  if (!project || project.length === 0) return [...colors];
  const rank = new Map<string, number>();
  project.forEach((c, i) => { const k = c.toLowerCase(); if (!rank.has(k)) rank.set(k, i); });
  const inP = colors.filter((c) => rank.has(c.toLowerCase())).sort((a, b) => rank.get(a.toLowerCase())! - rank.get(b.toLowerCase())!);
  const rest = colors.filter((c) => !rank.has(c.toLowerCase()));
  return [...inP, ...rest];
}

/** Said when the flag clears while a project palette is set (DESIGN
 *  2026-12-23-075): a read-out only, nothing new on screen. */
export const ALL_IN_PALETTE_LINE = 'All colors are in the project palette.';

/** The phone's Colors button, while the flag is up and the sheet closed,
 *  names it beside its small dot (DESIGN 2026-12-23-075). */
export function colorsButtonLabel(base: string, offPalette: boolean): string {
  return offPalette ? `${base} (colors outside the project palette)` : base;
}
