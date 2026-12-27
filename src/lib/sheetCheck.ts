// The sheet check's flags, wave 1 (build/sheet-check-plan.md sections 2 to
// 5; HQ 2026-12-24-059; DESIGN design/sheet-check-words.md). Pure functions
// over each animation's frames, run on the page when "Check this sheet" is
// pressed; the grid (CheckGrid) shows them, and the 8-direction set's grid
// will use the same ones later, with S as the set rules' reference.
//
// Each flag uses a tool the page already has, with that tool's own rule:
//   - the character changed: BUILD's checkResult (check 2), as it is in the
//     narrower card (tree 4ce3a1f1, thresholds frozen), frame 1 as the start;
//     its leftover check stays off, as the sheet's own is keyResidue's. The
//     card's "something added" rule (far colors, over-full shades) and its
//     pale half are gone (HQ 2026-12-27-018, -054), and the sheet's line that
//     rested on them with them;
//   - barely moves: motionCheck;
//   - leftover background: keyResidue, the rows Clean would take; and the
//     card's own leftover rule (the fill's pink in colors frame 1 does not
//     have), on typed rows but Attack, Cast, Destroy, Hurt and Death, on a
//     sheet whose magenta the page knows (HQ 2026-12-27-065 item 2, DESIGN
//     -086, REV -088, AUDIT -096), on the frames after keyResidue's clean;
//   - off palette: projectPalette's own count;
//   - size jump, feet drift and the set rules: Align frames' body measure.
// SHEET_CHECK holds this file's own first guesses (the 8-direction spec's,
// section 1A); each flag ships only once it is quiet on every good strip we
// own (BUILD-2's private harness, build/harness/sheet-check/).

import { measureFrame, type BodyMeasure } from '@/lib/alignFrames';
import { keyFindings, ROW_IDS, scanKeySheet, type KeyName } from '@/lib/keyResidue';
import { barelyMoves, motionTypeOf } from '@/lib/motionCheck';
import { offPalette, offPaletteColorsIn } from '@/lib/projectPalette';
import { checkResult, type RgbaImage } from '@/lib/resultCheck';

export type { RgbaImage } from '@/lib/resultCheck';
type Rgb = readonly [number, number, number];

export const SHEET_CHECK = {
  /** Size jump: one frame's body height differs from both neighbours by at
   *  least this many px... */
  sizeJumpPx: 2,
  /** ...and this share of their height... */
  sizeJumpShare: 0.08,
  /** ...while the neighbours agree within this many px. */
  neighboursAgreePx: 1,
  /** Feet drift: the feet row moves more than this across the loop. */
  feetDriftPx: 1,
  /** Feet row (set): an animation's usual feet row this far or more from the
   *  sheet's usual row is flagged. */
  feetRowPx: 2,
  /** Within this RGB distance of the background color, a pixel is
   *  background for the body measure (the result check's 24). */
  backgroundNear: 24,
} as const;

/** The order of a row's flags on screen (DESIGN). */
export const FLAG_ORDER = ['changed', 'barely-moves', 'size-jump', 'feet-drift', 'leftover', 'fill', 'off-palette'] as const;
export type RowFlagId = (typeof FLAG_ORDER)[number];

/** The result check does not run on these at all: a hit flashes and a death
 *  falls or fades, and the CC0 characters' Hit and Dead Hit both read as
 *  another character (the private harness, Dec 26). */
export const NO_RESULT_CHECK_TYPES: readonly string[] = ['hurt', 'death'];
/** The card's leftover rule does not run on these: a slash, a spell or a
 *  Destroy's pieces can be the fill's pink on purpose (the card passes it
 *  off on Attack and Destroy), and a hit's red flash over a blue or purple
 *  coat makes the fill's pink too (REV 2026-12-27-088 SC13-M1), as check 2
 *  stays off on Hurt and Death for the flash. A row with no type could be
 *  any of them. */
export const NO_FILL_TYPES: readonly string[] = ['attack', 'cast', 'destroy', 'hurt', 'death'];
/** Feet drift is off until it can tell a float from a drift. It ran on Idle
 *  only (walks and runs lift their feet and bob: our spartan walk 4 px, the
 *  CC0 runs 5 to 6 px), but on AUDIT's blind set a floating ghost's Idle
 *  bobs 12 px by design, with sparkles below that add 15 more: the line
 *  called the float a fault, and Align frames would flatten it (the gate,
 *  HQ 2026-12-27-054). It waits for a planted-foot measure (wave 2). */
export const FEET_DRIFT_TYPES: readonly string[] = [];
/** Size jump runs only where the size is meant to stay: an attack raises a
 *  weapon (our slash attack, 10 px in one frame) and a jump lands. Idle is
 *  left out too: an idle's sparkles, wisps or steam can sit close enough to
 *  count as the body (AUDIT's ghost: "27 px taller" for two sparkles; the
 *  gate, HQ 2026-12-27-054). */
export const SIZE_JUMP_TYPES: readonly string[] = ['walk', 'run'];
/** Left out of the set's feet row, as Align frames leaves them out. */
export const FEET_ROW_LEFT_OUT: readonly string[] = ['jump', 'death', 'destroy'];

export interface CheckAnimation {
  id: string;
  /** The row's own name, as the person sees it. */
  name: string;
  /** The sheet's type id (walk, idle...), or an Animate action; null when
   *  not known. */
  type: string | null;
  /** In strip order, all one size. */
  frames: readonly RgbaImage[];
}

export interface SheetCheckOptions {
  /** An opaque background color left in the frames; see-through pixels are
   *  background anyway. */
  background?: Rgb | null;
  /** The project palette ('#rrggbb'), when one is set. */
  projectPalette?: readonly string[] | null;
  /** "Height limit" in px, when the person set one. */
  heightLimit?: number | null;
  /** The key colors the page knows were the background (Send to Slicer's
   *  #FF00FF, or what Remove background took this visit), as the page's
   *  Leftover background strip is given them. Without one, no row is taken
   *  by default, so the flag says nothing. */
  knownKeys?: readonly KeyName[];
}

export type RowFlag =
  | { id: 'changed' | 'leftover' | 'fill'; frames: number[] }
  | { id: 'barely-moves'; frames: number[]; motion: number; type: string }
  | { id: 'size-jump'; frames: [number]; px: number; taller: boolean }
  | { id: 'feet-drift'; frames: number[]; px: number }
  | { id: 'off-palette'; frames: number[]; colors: number };

export type SetFlag =
  /** With exactly two animations taking part, `apart` is how far their feet
   *  rows differ, and the line blames neither (REV 2026-12-27-005 L3). */
  | { id: 'feet-row'; rows: { id: string; px: number; lower: boolean }[]; apart?: number }
  | { id: 'height'; limit: number; rows: { id: string; frames: number[] }[]; frames: number };

/** What ran on a sheet, in the quiet line's order (DESIGN 2026-12-27-066,
 *  HQ -065): "Nothing flagged" is about these and no more. Feet drift is off,
 *  so it is not here. */
export const RAN_ORDER = ['changed', 'barely-moves', 'size-jump', 'leftover', 'off-palette', 'feet-row', 'height'] as const;
export type RanId = (typeof RAN_ORDER)[number];

export interface SheetCheckResult {
  rows: { id: string; flags: RowFlag[] }[];
  set: SetFlag[];
  /** What looked at this sheet, in RAN_ORDER: each only where it could have
   *  flagged something. */
  ran: RanId[];
}

/** The ones named, in RAN_ORDER. */
function inOrder(ran: ReadonlySet<RanId>): RanId[] {
  return RAN_ORDER.filter((id) => ran.has(id));
}

/** A copy with the background color made see-through, for the body measure. */
function keyed(f: RgbaImage, bg: Rgb | null | undefined): RgbaImage {
  if (!bg) return f;
  const d = new Uint8ClampedArray(f.data);
  const n2 = SHEET_CHECK.backgroundNear * SHEET_CHECK.backgroundNear;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] - bg[0], g = d[i + 1] - bg[1], b = d[i + 2] - bg[2];
    if (r * r + g * g + b * b <= n2) d[i + 3] = 0;
  }
  return { width: f.width, height: f.height, data: d };
}

function bodies(frames: readonly RgbaImage[], bg: Rgb | null | undefined): (BodyMeasure | null)[] {
  return frames.map((f) => {
    const k = keyed(f, bg);
    return measureFrame({ width: k.width, height: k.height, data: k.data instanceof Uint8ClampedArray ? k.data : new Uint8ClampedArray(k.data) });
  });
}

const heightOf = (b: BodyMeasure) => b.feetRow - b.topRow + 1;

/** The lower middle value. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[(s.length - 1) >> 1];
}

/** Whether sizeJump has a frame to look at: three or more frames, and one
 *  drawn with both its neighbours (around the loop) drawn. */
function canJump(bs: readonly (BodyMeasure | null)[]): boolean {
  const n = bs.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) if (bs[(i - 1 + n) % n] && bs[i] && bs[(i + 1) % n]) return true;
  return false;
}

/** Size jump: one frame whose body is taller or shorter than both its
 *  neighbours (the loop wraps) while they agree. The largest such frame. */
export function sizeJump(bs: readonly (BodyMeasure | null)[]): { frame: number; px: number; taller: boolean } | null {
  const n = bs.length;
  if (n < 3) return null;
  let best: { frame: number; px: number; taller: boolean } | null = null;
  for (let i = 0; i < n; i++) {
    const a = bs[(i - 1 + n) % n], b = bs[i], c = bs[(i + 1) % n];
    if (!a || !b || !c) continue;
    const ha = heightOf(a), hb = heightOf(b), hc = heightOf(c);
    if (Math.abs(ha - hc) > SHEET_CHECK.neighboursAgreePx) continue;
    // With the neighbours within 1 px of each other and a jump of 2 px or
    // more, both differences have the same sign.
    const da = hb - ha, dc = hb - hc;
    const px = Math.min(Math.abs(da), Math.abs(dc));
    if (px < SHEET_CHECK.sizeJumpPx || px < SHEET_CHECK.sizeJumpShare * Math.min(ha, hc)) continue;
    if (!best || px > best.px) best = { frame: i, px, taller: da > 0 };
  }
  return best;
}

/** Feet drift: how far the feet row moves across the loop, when more than
 *  SHEET_CHECK.feetDriftPx; the frames off the usual row. */
export function feetDrift(bs: readonly (BodyMeasure | null)[]): { px: number; frames: number[] } | null {
  const rows = bs.flatMap((b, i) => (b ? [[i, b.feetRow] as const] : []));
  if (rows.length < 2) return null;
  const values = rows.map(([, r]) => r);
  const px = Math.max(...values) - Math.min(...values);
  if (px <= SHEET_CHECK.feetDriftPx) return null;
  const usual = median(values);
  return { px, frames: rows.filter(([, r]) => r !== usual).map(([i]) => i) };
}

/**
 * The frames as the flags read them: the rows Clean would take by default (no
 * art reason, with the page's known keys) taken out, so one bit of old
 * background is one flag, not also "a different character" or a taller frame. And
 * the strip places that had any.
 */
export function withoutLeftover(anim: CheckAnimation, opts: SheetCheckOptions = {}): { frames: RgbaImage[]; leftover: number[] } {
  if (anim.frames.length === 0) return { frames: [], leftover: [] };
  const map = new Map(anim.frames.map((f, i) => [String(i), { data: f.data, width: f.width, height: f.height }]));
  const scans = scanKeySheet(map);
  const known = opts.knownKeys && opts.knownKeys.length ? new Set(opts.knownKeys) : undefined;
  const taken = keyFindings(scans, undefined, known).filter((f) => f.art === null).map((f) => ROW_IDS.indexOf(f.row));
  const leftover: number[] = [];
  const frames = anim.frames.map((f, i) => {
    const scan = scans.get(String(i))!;
    if (!taken.some((k) => scan.counts[k].edge + scan.counts[k].inside > 0)) return f;
    leftover.push(i);
    const d = new Uint8ClampedArray(f.data);
    for (let p = 0; p < scan.marks.length; p++) if (scan.marks[p] && taken.includes(scan.marks[p] - 1)) d[p * 4 + 3] = 0;
    return { width: f.width, height: f.height, data: d };
  });
  return { frames, leftover };
}

/** One animation's flags, in FLAG_ORDER. `cleaned` is withoutLeftover's,
 *  when the caller has it already. */
export function checkAnimation(anim: CheckAnimation, opts: SheetCheckOptions = {}, cleaned?: { frames: RgbaImage[]; leftover: number[] }): RowFlag[] {
  return animationChecks(anim, opts, cleaned).flags;
}

/** checkAnimation, with what ran on the row. */
function animationChecks(anim: CheckAnimation, opts: SheetCheckOptions = {}, cleaned?: { frames: RgbaImage[]; leftover: number[] }): { flags: RowFlag[]; ran: Set<RanId> } {
  const flags: RowFlag[] = [];
  const ran = new Set<RanId>();
  if (anim.frames.length === 0) return { flags, ran };
  const type = motionTypeOf(anim.type);
  const bg = opts.background ?? null;

  // Leftover background first; the other flags read the frames without it.
  const { frames, leftover } = cleaned ?? withoutLeftover(anim, opts);

  // The result check, frame 1 standing in for the start: check 2 (the
  // character changed), and the card's leftover rule.
  // An unknown type says nothing here: it could be an attack's slash or a
  // hit's flash (the harness, with every type taken away, Dec 26).
  const check2 = frames.length >= 2 && !!type && !NO_RESULT_CHECK_TYPES.includes(type);
  // Only on a sheet that had the fill (magenta known: Send to Slicer, or
  // what Remove background took), as the card reads only its own
  // generations: elsewhere pink art that first shows after frame 1 is not
  // "the old background" (AUDIT 2026-12-27-096 SC14-M1).
  const fillOn = frames.length >= 2 && !!type && !NO_FILL_TYPES.includes(type) && !!opts.knownKeys?.includes('magenta');
  let fill: number[] = [];
  if (check2 || fillOn) {
    const rc = checkResult({ frames, start: frames[0], background: bg, checkLeftover: fillOn });
    // A picture of over 1024 colors is not pixel art: both say nothing.
    if (rc.reference !== 'none') {
      if (check2) ran.add('changed');
      if (fillOn) ran.add('leftover');
    }
    if (check2 && rc.changed.length) flags.push({ id: 'changed', frames: [...rc.changed] });
    if (fillOn) fill = [...rc.leftover];
  }

  const bm = barelyMoves({ frames, type, background: bg });
  if (bm.checked) ran.add('barely-moves');
  if (bm.checked && bm.flagged && type) flags.push({ id: 'barely-moves', frames: [], motion: bm.measure.largest, type });

  const bs = bodies(frames, bg);
  // Named only where sizeJump can look: a frame with both neighbours drawn
  // (AUDIT 2026-12-27-080 SC12-L2).
  if (type && SIZE_JUMP_TYPES.includes(type) && canJump(bs)) ran.add('size-jump');
  const jump = type && SIZE_JUMP_TYPES.includes(type) ? sizeJump(bs) : null;
  if (jump) flags.push({ id: 'size-jump', frames: [jump.frame], px: jump.px, taller: jump.taller });
  if (type && FEET_DRIFT_TYPES.includes(type)) {
    const drift = feetDrift(bs);
    if (drift) flags.push({ id: 'feet-drift', frames: drift.frames, px: drift.px });
  }

  // With no known key nothing is taken, so nothing was looked for.
  if (opts.knownKeys && opts.knownKeys.length) ran.add('leftover');
  if (leftover.length) flags.push({ id: 'leftover', frames: leftover });
  if (fill.length) flags.push({ id: 'fill', frames: fill });

  if (opts.projectPalette && opts.projectPalette.length) {
    ran.add('off-palette');
    const pal = opts.projectPalette;
    const off = frames.map((f, i) => (offPalette(f.data, pal).pixels > 0 ? i : -1)).filter((i) => i >= 0);
    if (off.length) flags.push({ id: 'off-palette', frames: off, colors: offPaletteColorsIn(frames.map((f) => f.data), pal) });
  }
  return { flags, ran };
}

/** The set rules, across the sheet's animations. */
export function checkSet(anims: readonly CheckAnimation[], opts: SheetCheckOptions = {}, measured?: ReadonlyMap<string, (BodyMeasure | null)[]>): SetFlag[] {
  return setChecks(anims, opts, measured).flags;
}

/** checkSet, with what ran across the sheet. */
function setChecks(anims: readonly CheckAnimation[], opts: SheetCheckOptions = {}, measured?: ReadonlyMap<string, (BodyMeasure | null)[]>): { flags: SetFlag[]; ran: Set<RanId> } {
  const out: SetFlag[] = [];
  const ran = new Set<RanId>();
  // Measured without the leftover background, as the row flags read them
  // (AUDIT 2026-12-26-061 L1: a bit of old background above the head made a
  // frame "taller").
  const bsOf = (a: CheckAnimation) => measured?.get(a.id) ?? bodies(withoutLeftover(a, opts).frames, opts.background);
  const all = anims.map((a) => ({ a, bs: bsOf(a) }));

  // Feet row: each animation's usual feet row against the sheet's.
  const usual = all.flatMap(({ a, bs }) => {
    const t = motionTypeOf(a.type);
    if (t && FEET_ROW_LEFT_OUT.includes(t)) return [];
    const rows = bs.flatMap((b) => (b ? [b.feetRow] : []));
    return rows.length ? [{ id: a.id, row: median(rows) }] : [];
  });
  if (usual.length >= 2) ran.add('feet-row');
  if (usual.length === 2) {
    // Two animations: the "usual row" would be a guess between them, so the
    // flag names both and blames neither.
    const apart = Math.abs(usual[0].row - usual[1].row);
    if (apart >= SHEET_CHECK.feetRowPx) out.push({ id: 'feet-row', rows: usual.map((u, k) => ({ id: u.id, px: apart, lower: u.row > usual[1 - k].row })), apart });
  } else if (usual.length > 2) {
    const sheet = median(usual.map((u) => u.row));
    const off = usual.filter((u) => Math.abs(u.row - sheet) >= SHEET_CHECK.feetRowPx).map((u) => ({ id: u.id, px: Math.abs(u.row - sheet), lower: u.row > sheet }));
    if (off.length) out.push({ id: 'feet-row', rows: off });
  }

  // Height: frames taller than the person's limit.
  const limit = opts.heightLimit;
  if (limit && limit > 0) {
    ran.add('height');
    const rows = all.map(({ a, bs }) => ({ id: a.id, frames: bs.flatMap((b, i) => (b && heightOf(b) > limit ? [i] : [])) })).filter((r) => r.frames.length);
    const frames = rows.reduce((n, r) => n + r.frames.length, 0);
    if (frames) out.push({ id: 'height', limit, rows, frames });
  }
  return { flags: out, ran };
}

/**
 * checkSheet in steps, one row at a time, awaiting `pause` between them, so
 * a page that cannot use a Worker still takes a press while a large sheet
 * is checked (REV 2026-12-27-005 L2, C19). The same answer as checkSheet.
 */
export async function checkSheetInSteps(anims: readonly CheckAnimation[], opts: SheetCheckOptions = {}, pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0))): Promise<SheetCheckResult> {
  const cleaned = new Map<string, { frames: RgbaImage[]; leftover: number[] }>();
  const measured = new Map<string, (BodyMeasure | null)[]>();
  const rows: SheetCheckResult['rows'] = [];
  const ran = new Set<RanId>();
  for (const a of anims) {
    const c = withoutLeftover(a, opts);
    cleaned.set(a.id, c);
    measured.set(a.id, bodies(c.frames, opts.background));
    const row = animationChecks(a, opts, c);
    rows.push({ id: a.id, flags: row.flags });
    for (const id of row.ran) ran.add(id);
    await pause();
  }
  const set = setChecks(anims, opts, measured);
  for (const id of set.ran) ran.add(id);
  return { rows, set: set.flags, ran: inOrder(ran) };
}

/** The whole sheet: set flags, then each row's. */
export function checkSheet(anims: readonly CheckAnimation[], opts: SheetCheckOptions = {}): SheetCheckResult {
  const cleaned = new Map(anims.map((a) => [a.id, withoutLeftover(a, opts)]));
  const measured = new Map(anims.map((a) => [a.id, bodies(cleaned.get(a.id)!.frames, opts.background)]));
  const ran = new Set<RanId>();
  const rows = anims.map((a) => {
    const row = animationChecks(a, opts, cleaned.get(a.id));
    for (const id of row.ran) ran.add(id);
    return { id: a.id, flags: row.flags };
  });
  const set = setChecks(anims, opts, measured);
  for (const id of set.ran) ran.add(id);
  return { rows, set: set.flags, ran: inOrder(ran) };
}
