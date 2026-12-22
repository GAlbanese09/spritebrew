/**
 * The project palette, slice P2 (HQ room 2026-12-21-009, -012 and -074;
 * DESIGN's spec specs/project-palette.md section 4, and DESIGN room
 * 2026-12-21-015 for half see-through pixels): palette-ordered exports.
 *
 * An indexed PNG (PNG-8) keeps the project palette in its own order: index 0
 * is see-through, and the palette's colors follow at 1, 2, 3 and on. Every
 * sheet in an export is written against the same palette, unused colors
 * included, so one palette-swap table recolors the whole cast. A pixel that
 * is not in the palette, or is half see-through, cannot be written: the
 * export page counts them (indexedScan), shows DESIGN's prompt
 * (exportPromptLine), and snaps only when the person chooses "Snap and
 * export" (snapForIndexed). Nothing is snapped silently.
 *
 * The palette files (.hex, .gpl and a 1-pixel PNG strip) go in the zip.
 * Pure apart from the zlib function passed in, so it is tested offline
 * (scripts/indexed-export-test.mjs).
 */

import { keyOf, type ColorKey } from './paletteRemap';
import { offPalette, snapPixels } from './projectPalette';
import { toHexFile } from './palettes';
import type { ZlibCompress } from './asepriteWriter';
import type { ExportPalette } from './exportEngine';

// ---- Words (DESIGN's spec, section 4; DESIGN 2026-12-21-015) ----
export const INDEXED_OPTION_LABEL = 'Indexed, project palette order (palette-swap safe)';
export const PALETTE_FILES_LABEL = 'Include the palette (.hex, .gpl, PNG strip)';
export const ASEPRITE_INDEXED_LABEL = 'Indexed (project palette)';
export const SNAP_AND_EXPORT = 'Snap and export';
export const EXPORT_FULL_COLOR = 'Export in full color';
export const INDEXED_TOO_MANY = 'Indexed export needs 255 colors or fewer.';
/** When an indexed export could not be written (words of BUILD's, for DESIGN). */
export const INDEXED_FAILED = 'Could not write the indexed PNG. Export in full color, or try again.';
const HARD_ALPHA = 'Indexed PNG needs every pixel fully solid or fully see-through.';

/** The export prompt's line, or null when every pixel can be written. */
export function exportPromptLine(offPalettePixels: number, halfSeeThroughPixels: number): string | null {
  const off = offPalettePixels, half = halfSeeThroughPixels;
  // "17,426", as the app's other counts read (AUDIT P2 r1 L1).
  const num = (n: number) => n.toLocaleString('en-US');
  const pixels = (n: number) => `${num(n)} ${n === 1 ? 'pixel is' : 'pixels are'}`;
  if (off > 0 && half > 0) {
    return `${pixels(off)} not in your project palette, and ${num(half)} ${half === 1 ? 'is' : 'are'} half see-through. ${HARD_ALPHA}`;
  }
  if (half > 0) return `${pixels(half)} half see-through. ${HARD_ALPHA}`;
  if (off > 0) return `${pixels(off)} not in your project palette. Snap them, or export in full color.`;
  return null;
}

// ---- One press, its plan ----
/** The export page's three presses: Download, and the prompt's two buttons. */
export type ExportPress = 'check' | 'snap' | 'full';

/**
 * What one press exports with (AUDIT P2 r1 L2): whether Download counts
 * first, and the palette options. Only "Snap and export" snaps, and only an
 * indexed export; "Export in full color" is never indexed; the palette files
 * go with any press when chosen. No project palette, or nothing chosen: no
 * palette options, the export as before.
 */
export function paletteExportPlan(
  press: ExportPress,
  project: { name: string; colors: string[]; names?: string[] } | null,
  indexedChosen: boolean,
  filesChosen: boolean,
): { countFirst: boolean; palette: ExportPalette | undefined } {
  const indexed = project !== null && indexedChosen && press !== 'full';
  if (!project || (!indexed && !filesChosen)) return { countFirst: false, palette: undefined };
  return {
    countFirst: indexed && press === 'check',
    palette: {
      name: project.name,
      colors: project.colors,
      names: project.names,
      indexed,
      snap: indexed && press === 'snap',
      files: filesChosen,
    },
  };
}

// ---- The order ----
/** The most colors an indexed PNG holds beside its see-through slot. */
export const INDEXED_MAX_COLORS = 255;

export interface IndexedOrder {
  /** The palette's colors, as '#rrggbb', at indexes 1, 2, 3 and on. */
  colors: string[];
  /** Entries in the PNG's palette: the see-through slot and the colors. */
  size: number;
}

function keyOfHex(hex: string): ColorKey | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  return m ? parseInt(m[1], 16) : null;
}

/** The palette in its own order after the see-through slot, or null when it
 *  has more colors than an indexed PNG holds (or none, or one that is not a
 *  color). */
export function indexedOrder(palette: readonly string[]): IndexedOrder | null {
  if (palette.length === 0 || palette.length > INDEXED_MAX_COLORS) return null;
  const colors: string[] = [];
  for (const c of palette) {
    const k = keyOfHex(c);
    if (k === null) return null;
    colors.push('#' + k.toString(16).padStart(6, '0'));
  }
  return { colors, size: colors.length + 1 };
}

// ---- The counts, and "Snap and export" ----
export interface IndexedScan {
  /** Pixels that are not see-through and whose color is not in the palette. */
  offPalette: number;
  /** Pixels neither fully solid nor fully see-through. */
  halfSeeThrough: number;
}

export function indexedScan(px: Uint8ClampedArray | Uint8Array, palette: readonly string[]): IndexedScan {
  let halfSeeThrough = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 0 && px[i] !== 255) halfSeeThrough++;
  return { offPalette: offPalette(px, palette).pixels, halfSeeThrough };
}

/** "Snap and export": alpha below 50% becomes see-through, 50% or more solid,
 *  then each color goes to its nearest palette color (the editor's "Reduce to
 *  palette", with nothing locked). A new array; the input is unchanged. */
export function snapForIndexed(px: Uint8ClampedArray | Uint8Array, palette: readonly string[]): Uint8ClampedArray {
  const hard = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue; // stays 0, 0, 0, 0
    hard[i] = px[i];
    hard[i + 1] = px[i + 1];
    hard[i + 2] = px[i + 2];
    hard[i + 3] = 255;
  }
  return new Uint8ClampedArray(snapPixels(hard, palette, []).out);
}

// ---- The PNG ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The palette indexes of an image: 0 for see-through, the palette's own
 *  place (plus one) for a solid pixel. Throws for a pixel that cannot be
 *  written, so a caller never writes one silently. */
export function paletteIndexes(
  px: Uint8ClampedArray | Uint8Array,
  palette: readonly string[],
): { order: IndexedOrder; indexes: Uint8Array } {
  const order = indexedOrder(palette);
  if (!order) throw new Error(INDEXED_TOO_MANY);
  const at = new Map<ColorKey, number>();
  order.colors.forEach((c, i) => {
    const k = parseInt(c.slice(1), 16);
    if (!at.has(k)) at.set(k, i + 1);
  });
  const n = px.length >> 2;
  const indexes = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const a = px[i + 3];
    if (a === 0) continue;
    if (a !== 255) throw new Error(`Pixel ${p} is half see-through; snap before an indexed export.`);
    const idx = at.get(keyOf(px[i], px[i + 1], px[i + 2]));
    if (idx === undefined) throw new Error(`Pixel ${p} is not in the project palette; snap before an indexed export.`);
    indexes[p] = idx;
  }
  return { order, indexes };
}

/** A PNG of color type 3 (8 bits a pixel) from palette indexes: PLTE holds
 *  `plte` in order, and tRNS, when `seeThroughSlot` is set, makes index 0
 *  alone see-through. */
async function writePalettePng(
  indexes: Uint8Array,
  width: number,
  height: number,
  plte: readonly ColorKey[],
  seeThroughSlot: boolean,
  zlib: ZlibCompress,
): Promise<Uint8Array> {
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width);
  iv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // color type: palette
  // compression 0, filter 0, interlace 0

  const pal = new Uint8Array(plte.length * 3);
  plte.forEach((k, i) => {
    pal[i * 3] = (k >> 16) & 255;
    pal[i * 3 + 1] = (k >> 8) & 255;
    pal[i * 3 + 2] = k & 255;
  });

  const raw = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y++) {
    // filter byte 0 (none) leads each row
    raw.set(indexes.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  const idat = await zlib(raw);

  const parts = [
    new Uint8Array(PNG_SIGNATURE),
    chunk('IHDR', ihdr),
    chunk('PLTE', pal),
    ...(seeThroughSlot ? [chunk('tRNS', new Uint8Array([0]))] : []),
    chunk('IDAT', idat),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** An indexed PNG (color type 3, 8 bits): PLTE is the see-through slot and
 *  then the palette in its own order, unused colors kept; tRNS makes index 0
 *  alone see-through. Throws for a pixel it cannot hold (snap first). */
export async function encodeIndexedPng(
  px: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  palette: readonly string[],
  zlib: ZlibCompress,
): Promise<Uint8Array> {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || px.length !== width * height * 4) {
    throw new Error('The image size does not match its pixels.');
  }
  const { order, indexes } = paletteIndexes(px, palette);
  const plte: ColorKey[] = [0, ...order.colors.map((c) => parseInt(c.slice(1), 16))];
  return writePalettePng(indexes, width, height, plte, true, zlib);
}

// ---- The palette files ----
/** .hex: one color a line, lowercase, no "#" (the editor's Export HEX). */
export function paletteHexFile(colors: readonly string[]): string {
  return toHexFile([...colors]);
}

/** .gpl: GIMP's header, the palette's name, then each color as "R G B" and
 *  its name ("Untitled" when it has none, as GIMP writes). */
export function paletteGplFile(name: string, colors: readonly string[], names?: readonly string[]): string {
  const title = name.replace(/[\r\n]+/g, ' ').trim() || 'Untitled';
  const n3 = (v: number) => String(v).padStart(3, ' ');
  const rows = colors.map((c, i) => {
    const k = keyOfHex(c) ?? 0;
    const label = (names?.[i] ?? '').replace(/[\r\n\t]+/g, ' ').trim() || 'Untitled';
    return `${n3((k >> 16) & 255)} ${n3((k >> 8) & 255)} ${n3(k & 255)}\t${label}`;
  });
  return `GIMP Palette\nName: ${title}\nColumns: 0\n#\n${rows.join('\n')}\n`;
}

/** The strip: a PNG 1 pixel high, one pixel for each color in palette order.
 *  It has no see-through pixel, so its own palette is exactly the colors
 *  (no slot), and a palette of 256 colors fits. */
export async function paletteStripPng(colors: readonly string[], zlib: ZlibCompress): Promise<Uint8Array> {
  const keys = colors.map(keyOfHex);
  if (keys.length === 0 || keys.length > 256 || keys.some((k) => k === null)) {
    throw new Error('A palette strip needs 1 to 256 colors.');
  }
  const indexes = Uint8Array.from(keys, (_, i) => i);
  return writePalettePng(indexes, keys.length, 1, keys as ColorKey[], false, zlib);
}
