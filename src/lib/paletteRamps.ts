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

import { keyOf, oklab, type ColorKey } from './paletteRemap';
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
    // Each place is noted as it is kept, so a place twice in one row is kept
    // once (AUDIT p5 r1 L1).
    const row: number[] = [];
    for (const i of r) {
      if (!Number.isInteger(i) || i < 0 || i >= count || seen.has(i)) continue;
      seen.add(i);
      row.push(i);
    }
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

// ---- The editor half (HQ 2026-12-26-042) ----

/** What Apply asks of the art: each of the row's colors that changed, to its
 *  shifted color, for the editor's remap (the layer drawn on, every frame,
 *  exact color, alpha kept). */
export function rampRecolorMapping(before: SavedPalette, after: SavedPalette, row: number): Map<ColorKey, ColorKey> {
  const m = new Map<ColorKey, ColorKey>();
  const places = before.rows?.[row] ?? [];
  for (const i of places) {
    const a = rgbFromHex(before.colors[i] ?? ''), b = rgbFromHex(after.colors[i] ?? '');
    if (!a || !b) continue;
    const ka = keyOf(a[0], a[1], a[2]), kb = keyOf(b[0], b[1], b[2]);
    if (ka !== kb && !m.has(ka)) m.set(ka, kb);
  }
  return m;
}

/** The art's side of a ramp shift: the recolor's undo step, as it stood
 *  right after it was made, and what it changed. */
export interface RampArtStep {
  pixels: number;
  frames: number;
  /** The layer drawn on, named when there are several art layers. */
  layer: string | null;
  index: number;
  entry: unknown;
}

/** The editor's art, given to the palette for "Shift ramp". */
export interface RampArt {
  /** Recolors the layer drawn on in every frame, one undo step. A refusal
   *  (a locked, hidden or reference layer) says why and changes nothing. */
  /** `palettes`: the palette before and after the shift, so the editor's
   *  own Undo and Redo can carry it with the recolor (AUDIT p5 r4 M1). */
  recolor: (mapping: ReadonlyMap<ColorKey, ColorKey>, palettes: { before: SavedPalette; after: SavedPalette }) => {
    step: RampArtStep | null;
    refused: string | null;
    /** Set when colors changed but none of them are on the layer drawn on
     *  (its name with several art layers). */
    nothing: { layer: string | null } | null;
  };
  /** Whether the step can still be undone: see artUndoStands. */
  stands: (step: RampArtStep) => boolean;
  /** Undoes the step if it still stands; whether it did. */
  undo: (step: RampArtStep) => boolean;
}

/** The art's Undo stands only while the recolor's marked entry is the
 *  newest in the history and nothing is lifted, since the store's undo()
 *  would otherwise undo a later step, or only put the lifted piece back
 *  (BUILD-2 2026-12-24-013; AUDIT p5 r5). `at`: where the mark is, -1 when
 *  the entry has left the history. */
export function artUndoStands(now: { index: number; floating: boolean }, at: number): boolean {
  return at >= 0 && !now.floating && now.index === at;
}

/** The layer drawn on, named in the line only when there are more than one
 *  art layer; reference layers do not count (AUDIT p5 r4 L1). */
export function rampLayerName(layers: readonly { name: string; role: string }[], active: number): string | null {
  const art = layers.filter((l) => l.role !== 'reference');
  return art.length > 1 ? layers[active]?.name ?? null : null;
}

// ---- The editor's own Undo and Redo (AUDIT p5 r4 M1, r5 M1 and M2) ----

/** The mark a recolor puts on its own history entry: the document and the
 *  picture kept for it. The store copies an entry with a spread when it
 *  undoes, redoes, switches layer or keeps an older entry lean, and a spread
 *  copies a symbol, so the mark stays with the entry wherever it moves, and
 *  goes when the entry leaves the history. The store reads no such key. */
export const RAMP_MARK: unique symbol = Symbol('spritebrew ramp shift');

/** Puts `token` on an entry, if it is one. */
export function markEntry(entry: unknown, token: object): void {
  if (entry && typeof entry === 'object') (entry as { [RAMP_MARK]?: object })[RAMP_MARK] = token;
}

/** Where the entry marked with `token` is, or -1. */
export function markedIndex(entries: readonly unknown[], token: object): number {
  for (let k = entries.length - 1; k >= 0; k--) {
    const e = entries[k];
    if (e && typeof e === 'object' && (e as { [RAMP_MARK]?: object })[RAMP_MARK] === token) return k;
  }
  return -1;
}

/** Which recolors change side as the history moves to `index`. A recolor
 *  whose entry is at `at` is 'after' while the history stands on it or
 *  beyond, 'before' while before it, however many steps lie between; one
 *  whose entry left the history (-1) lets go. Flips back come later
 *  recolors first, flips forward earlier ones first, so each palette is put
 *  back or shifted again from the state the next one left. */
export function rampFollow(watches: readonly { at: number; side: 'before' | 'after' }[], index: number): { flips: { i: number; to: 'before' | 'after' }[]; gone: number[] } {
  const back: { i: number; at: number }[] = [], fwd: { i: number; at: number }[] = [], gone: number[] = [];
  watches.forEach((w, i) => {
    if (w.at < 0) { gone.push(i); return; }
    const side = index >= w.at ? 'after' : 'before';
    if (side === w.side) return;
    (side === 'before' ? back : fwd).push({ i, at: w.at });
  });
  back.sort((a, b) => b.at - a.at);
  fwd.sort((a, b) => a.at - b.at);
  return { flips: [...back.map(({ i }) => ({ i, to: 'before' as const })), ...fwd.map(({ i }) => ({ i, to: 'after' as const }))], gone };
}

/** The rows a "Shift ramp" was opened on: the palette and its rows. Once
 *  they change, the open shift closes, so it never moves to the row that
 *  next takes its number (REV p5 REV-L1). A shift or a rename keeps them. */
export function rowsKey(p: SavedPalette): string {
  return JSON.stringify([p.id, p.rows ?? null]);
}

/** Whether "Ramp {n} shifted." and its Undo still stand: the palette is as
 *  Apply left it, the same colors in the same places and the same rows. Once
 *  anything else changes it, Undo would take that change away too, so the
 *  line goes (AUDIT p5 r1 M1). */
export function shiftUndoStands(current: SavedPalette | null | undefined, after: SavedPalette): boolean {
  if (!current || current.id !== after.id) return false;
  const a = current.colors, b = after.colors;
  if (a.length !== b.length || a.some((c, i) => c.toLowerCase() !== b[i].toLowerCase())) return false;
  return JSON.stringify(current.rows ?? null) === JSON.stringify(after.rows ?? null);
}

/** Undo of a shift: the colors and rows from before Apply, put back onto the
 *  palette as it is now, so anything else about it (a rename) stays (AUDIT
 *  p5 r2 L1). */
export function undoShift(current: SavedPalette, before: SavedPalette): SavedPalette {
  const next: SavedPalette = { ...current, colors: [...before.colors] };
  if (before.rows) next.rows = before.rows.map((r) => [...r]);
  else delete next.rows;
  return next;
}

// ---- The panel's words (DESIGN 2026-12-23-087) ----

export const SHOW_RAMPS_LABEL = 'Show as ramps';
export const NOT_IN_RAMP_LABEL = 'Not in a ramp';
export const NEW_RAMP_LABEL = 'New ramp';
export const MOVE_TO_NEW_RAMP_LABEL = 'Move to a new ramp';
export const SHIFT_RAMP_LABEL = 'Shift ramp';
export const HUE_LABEL = 'Hue';
export const BRIGHTNESS_LABEL = 'Brightness';
/** Hue in degrees, Brightness in hundredths of OKLCH lightness, steps of 1.
 *  Brightness stops at 30 either way: past that a ramp flattens into white
 *  or black (DESIGN -087). */
export const HUE_RANGE: readonly [number, number] = [-180, 180];
export const BRIGHTNESS_RANGE: readonly [number, number] = [-30, 30];

export const rampName = (n: number): string => `Ramp ${n}`;
export const moveToRampLabel = (n: number): string => `Move to Ramp ${n}`;
export const takeOutLabel = (n: number): string => `Take out of Ramp ${n}`;
export const rampShiftedLine = (n: number): string => `Ramp ${n} shifted.`;
/** In the editor, when Apply recolored the art (DESIGN -087): "Ramp 1
 *  shifted: 58 pixels recolored in 4 frames." With several art layers it
 *  names the layer drawn on, in quotes, as P4's offer does (DESIGN
 *  2026-12-24-028): "... recolored on layer "Ink" in 4 frames." */
export function rampShiftedEditorLine(n: number, pixels: number, frames: number, layer: string | null): string {
  const px = `${pixels} ${pixels === 1 ? 'pixel' : 'pixels'}`;
  const fr = `${frames} ${frames === 1 ? 'frame' : 'frames'}`;
  return `Ramp ${n} shifted: ${px} recolored${layer === null ? '' : ` on layer "${layer}"`} in ${fr}.`;
}
/** In the editor, when none of the shifted colors are on the layer drawn
 *  on, so the person knows why the art did not change (DESIGN
 *  2026-12-26-045). */
export function rampNothingRecoloredLine(n: number, layer: string | null): string {
  return `Ramp ${n} shifted. None of its colors are ${layer === null ? 'in the art' : `on layer "${layer}"`}.`;
}
/** A shift refused by the layer drawn on: its own line, then that the shift
 *  itself did not happen (DESIGN -045). */
export function refusedShiftLine(reason: string): string {
  return `${reason} Nothing was shifted.`;
}

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);
/** "Hue: +12°", "Hue: 0°". */
export const hueReadout = (v: number): string => `${HUE_LABEL}: ${signed(v)}°`;
/** "Brightness: -5", "Brightness: 0". */
export const brightnessReadout = (v: number): string => `${BRIGHTNESS_LABEL}: ${signed(v)}`;
