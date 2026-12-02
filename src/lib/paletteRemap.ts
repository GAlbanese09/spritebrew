/**
 * ED-16, palette remap across frames (the audit workbook's ED-16: "Preview a
 * palette remap across selected frames. Show affected colors and offer a
 * copy of the variant. Keep transparent pixels and preserve locked colors.").
 *
 * One mapping from each color in scope to a target color is applied to every
 * frame in scope, so the same color lands on the same color everywhere. A
 * pixel keeps its own alpha; a fully see-through pixel is never counted or
 * changed. "Reduce to palette" fills the mapping with each color's nearest
 * palette color in OKLab, where distance follows what the eye sees better
 * than RGB does; a locked color keeps itself.
 */

import type { Rgb } from './replaceColor';

// ---- Words (DESIGN's ticket design/tickets/remap-colors.md, 6fdc2abd) ----
export const REMAP_COLORS_LABEL = 'Remap colors\u2026';
export const REMAP_TITLE = 'Remap colors';
export const REMAP_LEAD = 'Change colors across frames in one go. Nothing changes until you apply.';
export const MATCH_TO_LABEL = 'Match to';
export const MATCH_LABEL = 'Match';
export const NO_PALETTE_LINE = 'Save or import a palette first, under Color.';
export const GO_TO_PALETTES_LABEL = 'Go to palettes';
export const CURRENT_COLOR_LABEL = 'Current color';
export const KEEP_THIS_COLOR_LABEL = 'Keep this color';
export const KEPT_LABEL = 'Kept';
export const KEEP_LABEL = 'Keep';
export const LIST_NOTE = 'Locked colors keep themselves. See-through pixels are never changed.';
export const SHOW_ORIGINAL_LABEL = 'Show original';
export const NO_COLORS_CHANGE_LINE = 'No colors change yet.';
export const APPLY_LABEL = 'Apply';
export const APPLY_COPY_LABEL = 'Apply to a copy';
export const COPY_REMOVE_HINT = 'Remove it on Upload & Slice if you change your mind.';
/** Save, Download PNG and Send to Animator wait while the panel is open,
 *  each described by this line (AUDIT 2026-12-01-179 M1; DESIGN -201). */
export const REMAP_HOLD_LINE = 'Apply or cancel Remap colors first.';
/** The list shows the most used colors up to here. */
export const REMAP_ROW_CAP = 64;

const many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
export function selectedFramesLabel(n: number): string {
  return `Selected frames (${n})`;
}
export function pxLabel(n: number): string {
  return `${n} px`;
}
export function changeLabel(from: string, to: string): string {
  return `Change ${from} to ${to}`;
}
/** A target's menu: its items are the colors (AUDIT -179 L2; the words,
 *  DESIGN 2026-12-01-201). */
export function targetMenuLabel(from: string): string {
  return `New color for ${from}`;
}
export function keepLabel(from: string): string {
  return `Keep ${from}`;
}
export function lockLabel(hex: string): string {
  return `Lock ${hex}`;
}
export function matchedLine(n: number, palette: string): string {
  return `${many(n, 'color', 'colors')} matched to "${palette}". Locked colors kept.`;
}
export function capLine(total: number): string {
  return `Showing the ${REMAP_ROW_CAP} most used of ${total} colors. "Match to a palette" maps every color, listed or not.`;
}
export function colorsChangeLine(colors: number, frames: number): string {
  return `${many(colors, 'color changes', 'colors change')} in ${many(frames, 'frame', 'frames')}.`;
}
export function recoloredLine(colors: number, frames: number): string {
  return `Recolored ${many(colors, 'color', 'colors')} in ${many(frames, 'frame', 'frames')}.`;
}
export function copyAddedLine(name: string): string {
  return `Added a new animation, "${name}", on Upload & Slice. Your original is unchanged.`;
}

/** The mapping the panel applies: every color in scope that changes, to its
 *  target; a locked color, or one with no target, keeps itself and is left
 *  out. */
export function effectiveMapping(
  colors: readonly ColorKey[],
  targets: ReadonlyMap<ColorKey, ColorKey>,
  locked: ReadonlySet<ColorKey>,
): Map<ColorKey, ColorKey> {
  const out = new Map<ColorKey, ColorKey>();
  for (const c of colors) {
    if (locked.has(c)) continue;
    const t = targets.get(c);
    if (t !== undefined && t !== c) out.set(c, t);
  }
  return out;
}

/** A color as one number, 0xRRGGBB. */
export type ColorKey = number;

export function keyOf(r: number, g: number, b: number): ColorKey {
  return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
}

export function rgbOfKey(c: ColorKey): Rgb {
  return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
}

/** The frames a remap covers: the one showing, the strip's selection, or
 *  every frame. */
export type RemapScope = 'frame' | 'selected' | 'all';

export interface RemapOptions {
  mapping: ReadonlyMap<ColorKey, ColorKey>;
  scope: RemapScope;
}

export interface ColorCount {
  key: ColorKey;
  count: number;
}

/** The colors in some frames: every pixel with alpha above 0 (inside
 *  `within` when given), counted across the frames, most used first and,
 *  at the same count, the lower key first. */
export function colorsIn(
  frames: readonly (Uint8ClampedArray | Uint8Array)[],
  within?: Uint8Array | null,
): ColorCount[] {
  const counts = new Map<ColorKey, number>();
  for (const px of frames) {
    const n = px.length >> 2;
    for (let p = 0; p < n; p++) {
      const i = p * 4;
      if (px[i + 3] === 0 || (within && !within[p])) continue;
      const c = keyOf(px[i], px[i + 1], px[i + 2]);
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key - b.key);
}

function linear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** A color in OKLab (Björn Ottosson's matrices): L from 0 (black) to 1
 *  (white), then a and b. */
export function oklab(c: Rgb): [number, number, number] {
  const r = linear(c[0]);
  const g = linear(c[1]);
  const b = linear(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** The squared OKLab distance between two colors. */
export function oklabDistance2(a: Rgb, b: Rgb): number {
  const x = oklab(a);
  const y = oklab(b);
  return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2;
}

/** Each color to its nearest palette color in OKLab (at the same distance,
 *  the earlier palette color); a locked color to itself. An empty palette
 *  maps every color to itself. */
export function nearestMapping(
  colors: readonly ColorKey[],
  palette: readonly Rgb[],
  locked: ReadonlySet<ColorKey>,
): Map<ColorKey, ColorKey> {
  const targets = palette.map((c) => ({ key: keyOf(c[0], c[1], c[2]), lab: oklab(c) }));
  const out = new Map<ColorKey, ColorKey>();
  for (const c of colors) {
    if (locked.has(c) || targets.length === 0) {
      out.set(c, c);
      continue;
    }
    const lab = oklab(rgbOfKey(c));
    let best = targets[0].key;
    let bestD = Infinity;
    for (const t of targets) {
      const d = (lab[0] - t.lab[0]) ** 2 + (lab[1] - t.lab[1]) ** 2 + (lab[2] - t.lab[2]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = t.key;
      }
    }
    out.set(c, best);
  }
  return out;
}

/** One frame with the mapping applied: a pixel whose color the mapping
 *  names (inside `within` when given) takes its target's color and keeps its
 *  own alpha; see-through and unnamed pixels stay. A new buffer, and the
 *  count of pixels whose color changed. */
export function applyMapping(
  px: Uint8ClampedArray | Uint8Array,
  mapping: ReadonlyMap<ColorKey, ColorKey>,
  within?: Uint8Array | null,
): { out: Uint8ClampedArray; changed: number } {
  const out = new Uint8ClampedArray(px);
  let changed = 0;
  const n = px.length >> 2;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (px[i + 3] === 0 || (within && !within[p])) continue;
    const from = keyOf(px[i], px[i + 1], px[i + 2]);
    const to = mapping.get(from);
    if (to === undefined || to === from) continue;
    out[i] = (to >> 16) & 255;
    out[i + 1] = (to >> 8) & 255;
    out[i + 2] = to & 255;
    changed++;
  }
  return { out, changed };
}
