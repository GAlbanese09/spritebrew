/**
 * "Suggest ramps" (DESIGN design/tickets/suggest-ramps.md; HQ 2026-12-29-075,
 * -083, -100): the colors under "Not in a ramp" sorted into new ramps by
 * color, dark to light. Existing ramps are not touched, and every color keeps
 * its place in the palette, so art mapped by place is unchanged; only the
 * rows change.
 *
 * "By color", not by material: the sort sees hue and lightness (OKLCH), not
 * cloth or metal, so a skin and a wood of one hue can land together.
 *
 * How it groups:
 * - Greys (chroma under GREY_CHROMA) form one ramp of their own.
 * - The other colors, in hue order around the wheel, join a group while the
 *   step to the next hue is at most HUE_STEP degrees and the group spans at
 *   most HUE_SPAN, which allows the hue shift pixel artists give a ramp
 *   (cooler shadows, warmer lights).
 * - Two colors of nearly one lightness (closer than SAME_LIGHT) cannot both
 *   sit in one ramp: the less colorful one is put out of the group.
 * - A group of more than MAX_RAMP colors splits at its widest step in
 *   chroma (muted against vivid) when that step stands out (at least
 *   CHROMA_BREAK times the group's mean step) and leaves MIN_RAMP colors or
 *   more on each side, again until every part holds MAX_RAMP or fewer: a
 *   ramp of twenty browns is no help to anyone.
 * - A long smooth run with no such step (REV-SR-L1) is cut by lightness
 *   into equal parts of MAX_RAMP or fewer, each taking every n-th color
 *   dark to light, so each part still runs from dark to light.
 * - A group needs MIN_RAMP colors; a color in a smaller group fits no ramp
 *   and stays out.
 *
 * Pure, so it is tested offline (scripts/suggest-ramps-test.mjs).
 */

import { oklab } from './paletteRemap';
import { rgbFromHex } from './replaceColor';
import { rowsOf } from './paletteRamps';
import type { SavedPalette } from './palettes';

export const GREY_CHROMA = 0.03;
export const HUE_STEP = 25;
export const HUE_SPAN = 60;
export const SAME_LIGHT = 0.02;
export const MIN_RAMP = 2;
export const MAX_RAMP = 8;
/** A chroma step splits a long group only when it is at least this many
 *  times the group's mean step (REV-SR-L1). */
export const CHROMA_BREAK = 2;
/** ...and at least this much in chroma, so a step of 8-bit rounding noise
 *  never splits a smooth run (AUDIT SR-L1). */
export const CHROMA_BREAK_MIN = 0.02;
/** The button shows while "Not in a ramp" holds this many colors or more. */
export const SUGGEST_MIN_LOOSE = 3;

interface Lch { i: number; L: number; C: number; h: number }

function lchOf(hex: string, i: number): Lch | null {
  const c = rgbFromHex(hex);
  if (!c) return null;
  const [L, a, b] = oklab(c);
  const C = Math.hypot(a, b);
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { i, L, C, h };
}

/** Dark to light; among equals, the palette's order. */
const byLight = (x: Lch, y: Lch) => x.L - y.L || x.i - y.i;

/** A ramp's colors with no two of one lightness. Walking dark to light in
 *  windows of SAME_LIGHT, each anchored on its darkest color, the most
 *  colorful color of a window is kept and the next window starts past the
 *  one kept. A color is never dropped only for being close to one that was
 *  itself replaced, so a run of small steps never collapses to one color
 *  (AUDIT SR-M1). */
function distinctLight(group: Lch[]): { kept: Lch[]; out: Lch[] } {
  const s = [...group].sort(byLight);
  const kept: Lch[] = [];
  const out: Lch[] = [];
  let i = 0;
  while (i < s.length) {
    const anchor = s[i];
    let pick = anchor;
    for (let j = i; j < s.length && s[j].L - anchor.L < SAME_LIGHT; j++) if (s[j].C > pick.C) pick = s[j];
    kept.push(pick);
    let k = i;
    for (; k < s.length && s[k].L - pick.L < SAME_LIGHT; k++) if (s[k] !== pick) out.push(s[k]);
    i = k;
  }
  return { kept, out };
}

/** A group too long for one ramp, split until every part holds MAX_RAMP
 *  colors or fewer: at its widest chroma step where that step stands out
 *  and leaves MIN_RAMP colors on each side, else by lightness. No part is
 *  ever under MIN_RAMP, so a split never drops a color by itself. */
function byChroma(group: Lch[]): Lch[][] {
  if (group.length <= MAX_RAMP) return [group];
  const s = [...group].sort((x, y) => x.C - y.C || x.i - y.i);
  const mean = (s[s.length - 1].C - s[0].C) / (s.length - 1);
  let at = -1;
  let widest = 0;
  for (let k = MIN_RAMP; k <= s.length - MIN_RAMP; k++) {
    const gap = s[k].C - s[k - 1].C;
    if (gap > widest) { widest = gap; at = k; }
  }
  if (at > 0 && widest >= CHROMA_BREAK * mean && widest >= CHROMA_BREAK_MIN) return [...byChroma(s.slice(0, at)), ...byChroma(s.slice(at))];
  return lightParts(s);
}

/** A smooth run cut by lightness into equal parts of MAX_RAMP or fewer:
 *  dark to light, part j takes every n-th color from the j-th, so every
 *  part spans the run from dark to light (and two colors of nearly one
 *  lightness land in different parts). */
function lightParts(group: Lch[]): Lch[][] {
  const s = [...group].sort(byLight);
  const n = Math.ceil(s.length / MAX_RAMP);
  return Array.from({ length: n }, (_, j) => s.filter((_, k) => k % n === j));
}

/** The chromatic colors in groups by hue. The circle is cut at its widest
 *  gap, so a red ramp that crosses 0 degrees stays one group. */
function hueGroups(colors: Lch[]): Lch[][] {
  if (colors.length === 0) return [];
  const s = [...colors].sort((x, y) => x.h - y.h || x.i - y.i);
  let cut = 0;
  let widest = -1;
  for (let k = 0; k < s.length; k++) {
    const next = s[(k + 1) % s.length];
    const gap = (next.h - s[k].h + 360) % 360 || (s.length === 1 ? 360 : 0);
    if (gap > widest) { widest = gap; cut = (k + 1) % s.length; }
  }
  const ring = [...s.slice(cut), ...s.slice(0, cut)];
  const groups: Lch[][] = [];
  let cur: Lch[] = [];
  let start = 0;
  for (const c of ring) {
    if (cur.length === 0) { cur = [c]; start = c.h; continue; }
    const step = (c.h - cur[cur.length - 1].h + 360) % 360;
    const span = (c.h - start + 360) % 360;
    if (step <= HUE_STEP && span <= HUE_SPAN) cur.push(c);
    else { groups.push(cur); cur = [c]; start = c.h; }
  }
  if (cur.length) groups.push(cur);
  return groups;
}

export interface Suggestion {
  /** The palette with the new rows after any it had; colors and places as
   *  they were. */
  palette: SavedPalette;
  /** New ramps made. */
  made: number;
  /** Colors put into them. */
  used: number;
  /** Loose colors that fit no ramp and stayed out. */
  left: number;
  /** The palette had ramps before the press. */
  hadRamps: boolean;
  /** With none made, why (DESIGN 2026-12-29-313): 'close' when every group
   *  of two or more fell under two only for colors of one lightness,
   *  'apart' when every color was alone in its group, null when neither or
   *  both. */
  why?: 'close' | 'apart' | null;
}

/** The suggestion for `p`'s loose colors; `made` is 0 when nothing groups,
 *  and then the palette is `p` itself. */
export function suggestRamps(p: SavedPalette): Suggestion {
  const { rows, loose } = rowsOf(p);
  const all = loose.map((i) => lchOf(p.colors[i], i)).filter((c): c is Lch => c !== null);
  const greys = all.filter((c) => c.C < GREY_CHROMA);
  const hued = all.filter((c) => c.C >= GREY_CHROMA);
  const candidates = [greys, ...hueGroups(hued)].filter((g) => g.length > 0);
  const made: number[][] = [];
  let close = false;
  let apart = false;
  for (const g of candidates) {
    if (g.length < MIN_RAMP) { apart = true; continue; }
    for (const part of byChroma(g)) {
      const { kept } = distinctLight(part);
      if (kept.length >= MIN_RAMP) made.push(kept.map((c) => c.i));
      else close = true;
    }
  }
  // Greys first, then the ramps around the wheel, each dark to light.
  const used = made.reduce((n, r) => n + r.length, 0);
  if (made.length === 0) return { palette: p, made: 0, used: 0, left: loose.length, hadRamps: rows.length > 0, why: close && !apart ? 'close' : apart && !close ? 'apart' : null };
  return {
    palette: { ...p, rows: [...rows, ...made] },
    made: made.length,
    used,
    left: loose.length - used,
    hadRamps: rows.length > 0,
  };
}

/** Whether the button shows: "Not in a ramp" holds 3 colors or more. */
export function canSuggest(p: SavedPalette): boolean {
  return rowsOf(p).loose.length >= SUGGEST_MIN_LOOSE;
}

/** Undo puts the rows back while the palette is as the press left it (as
 *  "Shift ramp"'s Undo does): the same colors in the same places and the
 *  same rows. */
export function suggestUndoStands(current: SavedPalette | null | undefined, after: SavedPalette): boolean {
  if (!current || current.id !== after.id) return false;
  return JSON.stringify(current.colors) === JSON.stringify(after.colors) && JSON.stringify(current.rows ?? []) === JSON.stringify(after.rows ?? []);
}

/** The palette as it was before the press: its rows back, anything else
 *  about it (a rename) kept. */
export function undoSuggest(current: SavedPalette, before: SavedPalette): SavedPalette {
  const next: SavedPalette = { ...current };
  if (before.rows && before.rows.length > 0) next.rows = before.rows.map((r) => [...r]);
  else delete next.rows;
  return next;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** DESIGN's words (drafts until HQ approves them). */
export const SUGGEST_WORDS = {
  button: 'Suggest ramps',
  hint: 'Sorts these colors into ramps by color, dark to light. You can move any color after.',
  none: 'No ramps found: these colors are too far apart to group. Move them into ramps one by one.',
  /** DESIGN 2026-12-29-313 (AUDIT SR-M1), approved in HQ -316: a line names
   *  a reason only when that reason is why nothing was made. */
  noneClose: 'No ramps found: these colors are too close to each other to sort from dark to light. Move them into ramps one by one.',
  nonePlain: 'No ramps found among these colors. Move them into ramps one by one.',
  noneLine: (why: 'close' | 'apart' | null): string => (why === 'close' ? SUGGEST_WORDS.noneClose : why === 'apart' ? SUGGEST_WORDS.none : SUGGEST_WORDS.nonePlain),
  undo: 'Undo',
  /** "Made 4 ramps from 14 colors. 2 colors fit no ramp and stayed out." */
  made: (s: Pick<Suggestion, 'made' | 'used' | 'left' | 'hadRamps'>) =>
    [
      `Made ${plural(s.made, 'ramp', 'ramps')} from ${plural(s.used, 'color', 'colors')}.`,
      s.left === 1 ? '1 color fit no ramp and stayed out.' : s.left > 1 ? `${s.left.toLocaleString('en-US')} colors fit no ramp and stayed out.` : '',
      s.hadRamps ? 'Your other ramps were not changed.' : '',
    ].filter(Boolean).join(' '),
  /** The way in from "Make variants" (the variants' panel). */
  variantsNone: 'Variants recolor ramps, and this palette has none yet.',
  variantsFew: 'Variants recolor ramps. Add colors to this palette to make one.',
};
