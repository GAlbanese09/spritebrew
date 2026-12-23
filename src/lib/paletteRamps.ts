/**
 * The project palette's ramps, slice P5, the palette half (DESIGN's spec
 * specs/project-palette.md, section 3; build/project-palette-5-plan.md).
 *
 * A ramp is a row of a saved palette's colors, dark to light, kept with the
 * palette as `rows` (each a list of the colors' places in `colors`; a color
 * sits in one row at most). "Shift ramp" turns a row's hue and moves its
 * lightness together in OKLCH, keeping each color's chroma and lowering it
 * only as far as sRGB needs, and every color keeps its place, so art that
 * maps by place still lines up. Pure, so it is tested offline
 * (scripts/project-palette-5-test.mjs).
 */

import { oklab } from './paletteRemap';
import { hexFromRgb, rgbFromHex, type Rgb } from './replaceColor';
import type { SavedPalette } from './palettes';

/** A color's OKLab lightness, 0 (black) to 1 (white); 0 for a bad value. */
export function lightness(hex: string): number {
  const c = rgbFromHex(hex);
  return c ? oklab(c)[0] : 0;
}

/** The rows and the colors in no row, by place, in the palette's order. */
export function rowsOf(p: SavedPalette): { rows: number[][]; loose: number[] } {
  const rows = (p.rows ?? []).map((r) => [...r]);
  const inRow = new Set(rows.flat());
  return { rows, loose: p.colors.map((_, i) => i).filter((i) => !inRow.has(i)) };
}

/** Rows read from storage, mended: whole places inside the palette, each
 *  once, empty rows dropped; undefined when nothing is left or the value is
 *  not a list. */
export function cleanRows(value: unknown, count: number): number[][] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<number>();
  const rows: number[][] = [];
  for (const r of value) {
    if (!Array.isArray(r)) continue;
    const row = r.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < count && !seen.has(i));
    for (const i of row) seen.add(i);
    if (row.length > 0) rows.push(row);
  }
  return rows.length > 0 ? rows : undefined;
}

/** The rows once the color at `index` is removed from the palette: it leaves
 *  its row, later places move down one, and a row left empty goes. */
export function rowsWithout(rows: readonly number[][] | undefined, index: number): number[][] | undefined {
  if (!rows) return undefined;
  const out = rows.map((r) => r.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i))).filter((r) => r.length > 0);
  return out.length > 0 ? out : undefined;
}

function withRows(p: SavedPalette, rows: number[][]): SavedPalette {
  const kept = rows.filter((r) => r.length > 0);
  const { rows: _old, ...rest } = p;
  void _old;
  return kept.length > 0 ? { ...rest, rows: kept } : rest;
}

/** The color at `index` taken out of its row, into no row. */
export function takeOut(p: SavedPalette, index: number): SavedPalette {
  return withRows(p, rowsOf(p).rows.map((r) => r.filter((i) => i !== index)));
}

/** The color at `index` moved into row `row` (or a new row at the end), in
 *  its dark-to-light place there. */
export function moveToRow(p: SavedPalette, index: number, row: number | 'new'): SavedPalette {
  if (index < 0 || index >= p.colors.length) return p;
  const rows = rowsOf(p).rows;
  const target = row === 'new' ? null : rows[row];
  if (row !== 'new' && !target) return p;
  const without = rows.map((r) => r.filter((i) => i !== index));
  if (target === null) return withRows(p, [...without, [index]]);
  const into = without[row as number];
  const l = lightness(p.colors[index]);
  const at = into.findIndex((i) => lightness(p.colors[i]) > l);
  into.splice(at < 0 ? into.length : at, 0, index);
  return withRows(p, without);
}

// ---- OKLCH, and back to sRGB ----

function fromOklab(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function encode(v: number): number {
  const c = Math.max(0, Math.min(1, v));
  return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
}

const EPS = 1e-4;
const inGamut = (rgb: [number, number, number]) => rgb.every((v) => v >= -EPS && v <= 1 + EPS);

/** One color with its hue turned by `hue` degrees and its lightness moved by
 *  `brightness` hundredths, chroma kept and lowered only as far as sRGB
 *  needs. A grey has no hue to turn; no turn and no move is no change. */
export function shiftColor(hex: string, hue: number, brightness: number): string {
  const c = rgbFromHex(hex);
  if (!c) return hex;
  if (hue % 360 === 0 && brightness === 0) return hex.toLowerCase();
  const [L0, a0, b0] = oklab(c);
  const C0 = Math.hypot(a0, b0);
  const L = Math.max(0, Math.min(1, L0 + brightness / 100));
  if (L >= 1 - EPS) return '#ffffff';
  if (L <= EPS) return '#000000';
  const h = Math.atan2(b0, a0) + ((C0 < 1e-3 ? 0 : hue) * Math.PI) / 180;
  const at = (C: number) => fromOklab(L, C * Math.cos(h), C * Math.sin(h));
  let C = C0;
  if (!inGamut(at(C))) {
    let lo = 0;
    let hi = C0;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (inGamut(at(mid))) lo = mid;
      else hi = mid;
    }
    C = lo;
  }
  const [r, g, b] = at(C).map(encode);
  const rgb: Rgb = [r, g, b];
  return hexFromRgb(rgb);
}

/** The palette's colors with row `row` shifted, for the preview; every
 *  other color, and every place, as it was. */
export function shiftRow(p: SavedPalette, row: number, hue: number, brightness: number): string[] {
  const r = rowsOf(p).rows[row];
  if (!r) return [...p.colors];
  const inRow = new Set(r);
  return p.colors.map((c, i) => (inRow.has(i) ? shiftColor(c, hue, brightness) : c));
}

/** The palette with row `row` shifted: its colors change in place, its rows
 *  and order stay. */
export function applyShift(p: SavedPalette, row: number, hue: number, brightness: number): SavedPalette {
  return { ...p, colors: shiftRow(p, row, hue, brightness) };
}
