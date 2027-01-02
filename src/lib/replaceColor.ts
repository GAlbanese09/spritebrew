/**
 * ED-06, Replace color (HQ 2026-12-01-055; DESIGN 2026-12-01-056; the
 * outside audit's ED-06; specs/editor-parity-2.md B). Pure, no DOM; tested
 * by scripts/editor-replace-test.mjs.
 *
 * A pixel matches when its R, G and B are each within the tolerance of
 * From's, as Fill's tolerance is per channel (0 to 64, "Exact" at 0).
 * Alpha is not compared, and a fully see-through pixel never matches. A
 * matched pixel takes To's color and keeps its own alpha, so translucent
 * edges stay translucent.
 */

import { FILL_TOLERANCE_MAX } from './editorTools';

// ---- Words (DESIGN 2026-12-01-056; drafts for HQ, C23) ----
export const REPLACE_COLOR_LABEL = 'Replace color…';
export const REPLACE_TITLE = 'Replace color';
export const FROM_LABEL = 'From';
export const TO_LABEL = 'To';
export const PICK_FROM_PICTURE_LABEL = 'Pick from the picture';
/** In From's hex place while it is empty (DESIGN -081). */
export const PICK_A_COLOR_LABEL = 'Pick a color';
export const USE_CURRENT_LABEL = 'Use current color';
export const THIS_FRAME_LABEL = 'This frame';
export const SELECTION_LABEL = 'Selection';
export const REPLACE_LABEL = 'Replace';
export const NO_MATCH_LINE = 'No pixels match. Raise the tolerance, or pick another color.';
export const REPLACE_EVERYWHERE_LABEL = 'Replace this color everywhere';

export function allFramesLabel(n: number): string {
  return `All ${n} frames`;
}
const pixelsWord = (n: number) => `${n} ${n === 1 ? 'pixel' : 'pixels'}`;
const framesWord = (k: number) => `${k} ${k === 1 ? 'frame' : 'frames'}`;
/** The count under the panel: "in this frame" when the replace stays in the
 *  frame showing. */
export function willChangeLine(pixels: number, frames: number, thisFrame: boolean): string {
  return `${pixelsWord(pixels)} in ${thisFrame ? 'this frame' : framesWord(frames)} will change.`;
}
/** The status line after Replace. */
export function replacedLine(pixels: number, frames: number): string {
  return `Replaced ${pixelsWord(pixels)} in ${framesWord(frames)}.`;
}

export type Rgb = readonly [number, number, number];
export type ReplaceScope = 'frame' | 'all' | 'selection';
export interface ReplaceOptions {
  from: Rgb;
  to: Rgb;
  /** 0 to 64, per channel, as Fill's. */
  tolerance: number;
  scope: ReplaceScope;
}

/** "#rrggbb" to [r, g, b], or null. */
export function rgbFromHex(hex: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function hexFromRgb(c: Rgb): string {
  return `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

/** The pixels a replace of `from` changes: R, G and B each within the
 *  tolerance, alpha above 0, and inside `within` when one is given. */
export function replaceMask(
  px: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  from: Rgb,
  tolerance: number,
  within?: Uint8Array | null,
): { mask: Uint8Array; count: number } {
  const N = W * H;
  const mask = new Uint8Array(N);
  if (px.length < N * 4) return { mask, count: 0 };
  const t = Math.max(0, Math.min(FILL_TOLERANCE_MAX, Math.round(tolerance || 0)));
  const [fr, fg, fb] = from;
  let count = 0;
  for (let p = 0, i = 0; p < N; p++, i += 4) {
    if (px[i + 3] === 0 || (within && !within[p])) continue;
    if (Math.abs(px[i] - fr) <= t && Math.abs(px[i + 1] - fg) <= t && Math.abs(px[i + 2] - fb) <= t) {
      mask[p] = 1;
      count++;
    }
  }
  return { mask, count };
}

/** A new buffer: every masked pixel takes `to`'s color with its own alpha. */
export function applyReplace(px: Uint8ClampedArray | Uint8Array, mask: Uint8Array, to: Rgb): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px);
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    if (!mask[p]) continue;
    out[i] = to[0];
    out[i + 1] = to[1];
    out[i + 2] = to[2];
  }
  return out;
}

// ---- The phone sheet's view (DESIGN 2026-12-01-081) ----
// On a phone the canvas view ends above Replace color's sheet. When the
// sheet's reach over the canvas area changes, the view is fitted to the
// room above it, unless the person moved the view since the last fit;
// when the sheet closes, the view from before it first reached over the
// canvas comes back. The editor applies the steps; these decide them.

export interface SheetView {
  zoom: number;
  pan: { x: number; y: number };
}
export interface SheetViewState {
  /** How far the sheet reaches over the canvas area, in CSS px. */
  inset: number;
  /** The view before the sheet first reached over the canvas. */
  saved: SheetView | null;
  /** The view the last fit gave. */
  fitted: SheetView | null;
}
export const SHEET_VIEW_START: SheetViewState = { inset: 0, saved: null, fitted: null };

/** The same view: zoom within a millionth, pan within half a pixel. */
export function sameView(a: SheetView, b: SheetView): boolean {
  return Math.abs(a.zoom - b.zoom) <= 1e-6 && Math.abs(a.pan.x - b.pan.x) <= 0.5 && Math.abs(a.pan.y - b.pan.y) <= 0.5;
}

/** The sheet now reaches `inset` px over the canvas. step 'none': no
 *  change; 'fit': fit the room above it; 'keep': the person moved the view
 *  since the last fit, so it stays theirs. */
export function sheetInset(
  s: SheetViewState,
  inset: number,
  current: SheetView,
): { state: SheetViewState; step: 'none' | 'fit' | 'keep' } {
  if (inset === s.inset) return { state: s, step: 'none' };
  const saved = s.saved ?? { zoom: current.zoom, pan: { ...current.pan } };
  const moved = !!s.fitted && !sameView(current, s.fitted);
  return { state: { ...s, inset, saved }, step: moved ? 'keep' : 'fit' };
}

/** How far the sheet reaches past the view's bottom: its reach over the
 *  canvas area when that is higher than where the view already ends (the
 *  frame strip's inset), else 0, so a sheet no higher than the strip asks
 *  for no fit and saves no view to put back later (AUDIT ship-6-repairs-r1,
 *  XF-R1). */
export function sheetReach(sheet: number, viewEnds: number): number {
  return sheet > viewEnds ? sheet : 0;
}

/** After a fit: the view it gave. */
export function sheetFitted(s: SheetViewState, view: SheetView): SheetViewState {
  return { ...s, fitted: { zoom: view.zoom, pan: { ...view.pan } } };
}

/** The sheet closed: the view to bring back, or null when it never
 *  reached over the canvas. */
export function sheetClosed(s: SheetViewState): { state: SheetViewState; restore: SheetView | null } {
  return { state: SHEET_VIEW_START, restore: s.saved };
}

/** The scope radio a key moves to (Right and Down the next, Left and Up
 *  the one before, round the ends; Home the first, End the last), or null
 *  for a key the switch does not take. */
export function scopeKeyTarget(key: string, at: number, n: number): number | null {
  if (n <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (at + 1) % n;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (at - 1 + n) % n;
    case 'Home':
      return 0;
    case 'End':
      return n - 1;
    default:
      return null;
  }
}
