/**
 * Recolor variants, slice 1, the pure part (HQ 2026-12-29-006; DESIGN
 * design/tickets/recolor-variants.md; BUILD-2 build/recolor-variants-plan.md).
 *
 * A variant is a recolored copy of the open sheet: each of the project
 * palette's ramps turned by "Shift ramp"'s own math (shiftRow, in OKLCH,
 * chroma kept), and only pixels whose color is exactly a ramp color change.
 * The sheet never changes. A variant is a few numbers: a name, and a hue and
 * brightness per ramp, kept per project palette in this browser.
 *
 * Pure, so it is tested offline (scripts/recolor-variants-test.mjs).
 */
import { applyShift, BRIGHTNESS_RANGE, HUE_RANGE, rampRecolorMapping, rowsOf } from './paletteRamps';
import { keyOf, rgbOfKey, type ColorKey } from './paletteRemap';
import type { SavedPalette, StorageLike } from './palettes';

/** One ramp's turn in a variant. `places` and `colors` are the ramp's as they
 *  were when it was kept, so the shift can find its ramp again after the
 *  palette's ramps change. */
export interface RampShift {
  row: number;
  hue: number;
  brightness: number;
  places: number[];
  colors: string[];
}

export interface RecolorVariant {
  id: string;
  name: string;
  shifts: RampShift[];
}

/** Three variants beside the original: four tiles. */
export const MAX_VARIANTS = 3;
/** A new variant's turn on the biggest ramp: Variant 1, 2, 3. */
export const DEFAULT_HUES: readonly number[] = [120, -120, 60];
/** DESIGN's starting line, in whole percent: under it the button warns. */
export const SHARE_LINE = 80;

// ---- The share ----

export interface RampShare {
  /** Drawn pixels (not see-through), every frame. */
  opaque: number;
  /** Of those, the ones exactly a ramp color. */
  inRamp: number;
  /** inRamp of opaque, in whole percent, rounded down; 0 with nothing drawn. */
  percent: number;
  /** Drawn pixels per ramp, by the palette's ramp order. */
  rampPixels: number[];
  /** Distinct drawn colors in no ramp ("2 colors are not in a ramp"). */
  loose: number;
}

function rampKeys(palette: SavedPalette): Map<ColorKey, number> {
  const m = new Map<ColorKey, number>();
  rowsOf(palette).rows.forEach((row, r) => {
    for (const i of row) {
      const k = keyOfHex(palette.colors[i]);
      if (k !== null && !m.has(k)) m.set(k, r);
    }
  });
  return m;
}

function keyOfHex(hex: string | undefined): ColorKey | null {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  return parseInt(hex.slice(1), 16);
}

/** How much of the art the ramps can recolor: the frames as they download
 *  (every visible layer but reference layers, laid down). */
export function rampShare(frames: readonly (Uint8ClampedArray | Uint8Array)[], palette: SavedPalette): RampShare {
  const keys = rampKeys(palette);
  const rampPixels = rowsOf(palette).rows.map(() => 0);
  const loose = new Set<ColorKey>();
  let opaque = 0;
  let inRamp = 0;
  for (const px of frames) {
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      opaque++;
      const k = keyOf(px[i], px[i + 1], px[i + 2]);
      const r = keys.get(k);
      if (r === undefined) loose.add(k);
      else {
        inRamp++;
        rampPixels[r]++;
      }
    }
  }
  return { opaque, inRamp, percent: opaque > 0 ? Math.floor((100 * inRamp) / opaque) : 0, rampPixels, loose: loose.size };
}

/** The ramp with the most pixels in the art (the lowest on a tie); -1 when
 *  no ramp is in the art. */
export function biggestRamp(share: RampShare): number {
  let best = -1;
  for (let r = 0; r < share.rampPixels.length; r++) if (share.rampPixels[r] > 0 && (best < 0 || share.rampPixels[r] > share.rampPixels[best])) best = r;
  return best;
}

export type MakeState = 'no-palette' | 'no-ramps' | 'none' | 'low' | 'ready';

/** The button's state, by DESIGN's table. */
export function makeState(palette: SavedPalette | null, share: RampShare | null): MakeState {
  if (!palette) return 'no-palette';
  if (rowsOf(palette).rows.length === 0) return 'no-ramps';
  if (!share || share.inRamp === 0) return 'none';
  return share.percent < SHARE_LINE ? 'low' : 'ready';
}

// ---- Variants ----

let seq = 0;
function newId(): string {
  seq += 1;
  return `v${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

function rampOf(palette: SavedPalette, row: number): { places: number[]; colors: string[] } {
  const places = [...(rowsOf(palette).rows[row] ?? [])];
  return { places, colors: places.map((i) => palette.colors[i].toLowerCase()) };
}

/** The next variant, already recolored: the first of Variant 1, 2, 3 whose
 *  name is free, turned by its default hue on the biggest ramp. Null at three
 *  variants, or when no ramp is in the art. */
export function newVariant(existing: readonly RecolorVariant[], palette: SavedPalette, share: RampShare): RecolorVariant | null {
  if (existing.length >= MAX_VARIANTS) return null;
  const row = biggestRamp(share);
  if (row < 0) return null;
  const names = new Set(existing.map((v) => v.name));
  let n = 1;
  while (n < MAX_VARIANTS && names.has(`Variant ${n}`)) n++;
  const { places, colors } = rampOf(palette, row);
  return { id: newId(), name: `Variant ${n}`, shifts: [{ row, hue: DEFAULT_HUES[n - 1], brightness: 0, places, colors }] };
}

/** The exact-color map a variant applies: each shifted ramp by "Shift ramp"'s
 *  own math, from the palette as it is (ramps share no color). */
export function variantMapping(palette: SavedPalette, shifts: readonly RampShift[]): Map<ColorKey, ColorKey> {
  const out = new Map<ColorKey, ColorKey>();
  const rows = rowsOf(palette).rows;
  for (const s of shifts) {
    if (!rows[s.row]) continue;
    const m = rampRecolorMapping(palette, applyShift(palette, s.row, s.hue, s.brightness), s.row);
    for (const [a, b] of m) if (!out.has(a)) out.set(a, b);
  }
  return out;
}

/** A recolored copy: exact mapped colors take their new color, alpha kept;
 *  every other byte as it was. */
export function recolorPixels(px: Uint8ClampedArray, mapping: ReadonlyMap<ColorKey, ColorKey>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px);
  if (mapping.size === 0) return out;
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    const to = mapping.get(keyOf(out[i], out[i + 1], out[i + 2]));
    if (to === undefined) continue;
    const [r, g, b] = rgbOfKey(to);
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
  }
  return out;
}

/** The frames in one row, left to right (Export's "Strip"). */
export function stripSheet(frames: readonly Uint8ClampedArray[], width: number, height: number): { width: number; height: number; data: Uint8ClampedArray } {
  const W = width * frames.length;
  const data = new Uint8ClampedArray(W * height * 4);
  frames.forEach((f, n) => {
    for (let y = 0; y < height; y++) data.set(f.subarray(y * width * 4, (y + 1) * width * 4), (y * W + n * width) * 4);
  });
  return { width: W, height, data };
}

// ---- File names (DESIGN's rules) ----

const slug = (s: string) => s.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '');
const baseOf = (base: string) => slug(base) || 'sprite';

/** The name the variants' files are built from ("slime"), shown under the
 *  original at 1280 (DESIGN 2026-12-29-058). */
export function sheetBaseName(base: string): string {
  return baseOf(base);
}

/** "slime_green.png": the sheet's base, an underscore and the variant's
 *  name, lower case with hyphens; "variant-N" for an empty name; "-2", "-3"
 *  for a name already taken. */
export function variantFileName(base: string, name: string, index: number, taken: readonly string[]): string {
  const b = baseOf(base);
  const s = slug(name) || `variant-${index}`;
  let file = `${b}_${s}.png`;
  for (let k = 2; taken.includes(file); k++) file = `${b}_${s}-${k}.png`;
  return file;
}

/** The file names of a set of variants, in order, none repeated. */
export function variantFileNames(base: string, names: readonly string[]): string[] {
  const out: string[] = [];
  names.forEach((n, i) => out.push(variantFileName(base, n, i + 1, out)));
  return out;
}

export function zipName(base: string): string {
  return `${baseOf(base)}_variants.zip`;
}

// ---- Kept, per project palette, in this browser ----

export const VARIANTS_KEY = 'spritebrew_recolor_variants';
/** Where a stored value this version cannot read is kept, untouched, the
 *  first time variants are written over it (AUDIT VAR-L3). */
export const VARIANTS_ASIDE_KEY = 'spritebrew_recolor_variants_unread';

interface Entry { colors: number | null; variants: unknown }

function readAll(storage: StorageLike | null): Record<string, Entry> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(VARIANTS_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    if (!v || v.v !== 1 || typeof v.byPalette !== 'object' || v.byPalette === null) return {};
    const out: Record<string, Entry> = {};
    for (const [id, e] of Object.entries(v.byPalette as Record<string, unknown>)) {
      if (Array.isArray(e)) out[id] = { colors: null, variants: e };
      else if (e && typeof e === 'object') {
        const o = e as { colors?: unknown; variants?: unknown };
        out[id] = { colors: Number.isInteger(o.colors) ? (o.colors as number) : null, variants: o.variants };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function isThisVersion(raw: string): boolean {
  try {
    const v = JSON.parse(raw);
    return !!v && v.v === 1 && typeof v.byPalette === 'object' && v.byPalette !== null;
  } catch {
    return false;
  }
}

/** Keep this palette's variants; the others stay as they are. False when the
 *  browser will not keep them. */
export function writeVariants(storage: StorageLike | null, palette: SavedPalette, variants: readonly RecolorVariant[]): boolean {
  if (!storage) return false;
  try {
    // A value of another version, or one that does not parse, is kept aside
    // once rather than written over (AUDIT VAR-L3).
    const raw = storage.getItem(VARIANTS_KEY);
    if (raw !== null && !isThisVersion(raw) && storage.getItem(VARIANTS_ASIDE_KEY) === null) storage.setItem(VARIANTS_ASIDE_KEY, raw);
    const all = readAll(storage);
    all[palette.id] = { colors: palette.colors.length, variants: variants.slice(0, MAX_VARIANTS) };
    storage.setItem(VARIANTS_KEY, JSON.stringify({ v: 1, byPalette: all }));
    return true;
  } catch {
    return false;
  }
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, Math.round(v)));
const ints = (v: unknown) => (Array.isArray(v) ? v.filter((i): i is number => Number.isInteger(i) && i >= 0) : []);
const hexes = (v: unknown) => (Array.isArray(v) ? v.filter((h): h is string => typeof h === 'string' && /^#[0-9a-fA-F]{6}$/.test(h)).map((h) => h.toLowerCase()) : []);

/** A kept shift's ramp in the palette as it is now: the ramp sharing the most
 *  colors with it; or, when none does and the palette has as many colors as
 *  when it was kept (a ramp recolored in place), the one sharing the most
 *  places. Either only when it holds most of the kept ramp's colors or
 *  places, so one shared color never reattaches a deleted ramp to another
 *  (AUDIT VAR-L2). -1 when there is none: the ramp was deleted. */
function findRamp(s: { places: number[]; colors: string[] }, palette: SavedPalette, keptCount: number | null): number {
  const rows = rowsOf(palette).rows;
  const best = (score: (row: number[]) => number, of: number) => {
    let at = -1;
    let top = 0;
    rows.forEach((row, r) => {
      const n = score(row);
      if (n > top) {
        top = n;
        at = r;
      }
    });
    return top * 2 > of ? at : -1;
  };
  const want = new Set(s.colors);
  const byColor = best((row) => row.filter((i) => want.has((palette.colors[i] ?? '').toLowerCase())).length, want.size);
  if (byColor >= 0) return byColor;
  if (keptCount !== null && keptCount === palette.colors.length) {
    const places = new Set(s.places);
    return best((row) => row.filter((i) => places.has(i)).length, places.size);
  }
  return -1;
}

/** This palette's kept variants, mended and fitted to its ramps as they are
 *  now: a shift follows its ramp, a deleted ramp drops out, hue and
 *  brightness stay in "Shift ramp"'s ranges, three at most. */
export function readVariants(storage: StorageLike | null, paletteId: string, palette: SavedPalette): RecolorVariant[] {
  const e = readAll(storage)[paletteId];
  if (!e || !Array.isArray(e.variants)) return [];
  const out: RecolorVariant[] = [];
  for (const v of e.variants) {
    if (out.length >= MAX_VARIANTS) break;
    if (!v || typeof v !== 'object') continue;
    const o = v as { id?: unknown; name?: unknown; shifts?: unknown };
    const shifts: RampShift[] = [];
    const used = new Set<number>();
    for (const s of Array.isArray(o.shifts) ? o.shifts : []) {
      if (!s || typeof s !== 'object') continue;
      const t = s as { hue?: unknown; brightness?: unknown; places?: unknown; colors?: unknown };
      if (typeof t.hue !== 'number' || typeof t.brightness !== 'number' || !Number.isFinite(t.hue) || !Number.isFinite(t.brightness)) continue;
      const row = findRamp({ places: ints(t.places), colors: hexes(t.colors) }, palette, e.colors);
      if (row < 0 || used.has(row)) continue;
      used.add(row);
      const { places, colors } = rampOf(palette, row);
      shifts.push({ row, hue: clamp(t.hue, HUE_RANGE), brightness: clamp(t.brightness, BRIGHTNESS_RANGE), places, colors });
    }
    out.push({ id: typeof o.id === 'string' && o.id ? o.id : newId(), name: typeof o.name === 'string' ? o.name.slice(0, 60) : '', shifts });
  }
  return out;
}
