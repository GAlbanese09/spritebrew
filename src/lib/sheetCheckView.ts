// What the sheet check's panel shows, from the library's flags (sheetCheck.ts)
// and DESIGN's words (sheetCheckWords.ts): the heading, the set lines, and
// each row's lines and marks. Pure, so the panel only draws it.
//
// The typed rule (BUILD-2 2026-12-26-015, DESIGN 2026-12-26-020, HQ
// 2026-12-26-022): a row counts as typed when the sheet's hints gave its type,
// or when its type is not the default Idle. Otherwise it is unknown: only
// leftover background, off palette and the set rules run on it, and it shows
// the unknown line, which is not a flag and is not counted.

import { ANIMATION_TYPES } from '@/lib/constants';
import { FLAG_ORDER, type RowFlag, type SetFlag, type SheetCheckResult } from '@/lib/sheetCheck';
import { SHEET_CHECK_WORDS as W, type SheetFlagId } from '@/lib/sheetCheckWords';

/** The type a new row gets when nothing names one (defaultAnimationType). */
export const DEFAULT_TYPE = 'idle';

/** Generation styles whose own rows are named Idle (AnimationPanel's style
 *  rows). `any_animation` and `vfx` are left out: their Idle is a stand-in. */
const IDLE_STYLES: readonly string[] = ['walking_and_idle', 'small_sprites', 'advanced_animation_idle'];

/**
 * Whether the sheet's hints name Idle: the sheet's own type from Send to
 * Slicer or the Gallery, or a generation style that names idle rows
 * (`styleKey` is resolveStyleRowKey's, `style` the raw style id).
 */
export function idleFromHints(hints: { animationType?: string } | null | undefined, style: string | null | undefined, styleKey: string | null | undefined): boolean {
  if (hints?.animationType === DEFAULT_TYPE) return true;
  if (style === 'any_animation_idle') return true;
  return !!styleKey && IDLE_STYLES.includes(styleKey);
}

/** The type the check reads for a row, or null when the row is unknown. */
export function checkTypeFor(type: string, idleHinted: boolean, checkedAsIdle: boolean): string | null {
  if (type !== DEFAULT_TYPE) return type;
  return idleHinted || checkedAsIdle ? type : null;
}

/** The editor's rows: a tag named exactly a type word (any case, spaces
 *  trimmed) is typed, in the editor only (DESIGN 2026-12-26-034, HQ
 *  2026-12-26-043). "Walk Cycle",
 *  "walk_left" and "Walk 2" stay unknown. */
const TAG_TYPES: ReadonlyMap<string, string> = new Map(
  ANIMATION_TYPES.flatMap((t) => [[t.id.toLowerCase(), t.id], [t.label.toLowerCase(), t.id]] as [string, string][])
);
export function tagType(name: string): string | null {
  return TAG_TYPES.get(name.trim().toLowerCase()) ?? null;
}

/** The editor's "Check as" menu: the types with motion checks, in lower case
 *  as the flag lines spell them (DESIGN 2026-12-26-034). */
export const CHECK_AS_TYPES: readonly string[] = ['walk', 'run', 'idle', 'attack', 'jump', 'destroy', 'death'];

export type FixKind = 'editor' | 'align' | 'clean' | 'snap';

export interface ViewLine {
  /** Stable for "Not a problem": `{rowId}:{flag}`, or `set:{flag}`. */
  key: string;
  flag: SheetFlagId | 'feet-row' | 'height';
  text: string;
  fix: FixKind | null;
  /** Open in the editor: the strip place to open at. */
  at?: number;
  /** Align frames: the animation to put in scope; absent means all frames. */
  scope?: string;
}

export interface ViewRow {
  id: string;
  name: string;
  /** The row's motion was not checked: its type was only the default. */
  unknown: boolean;
  lines: ViewLine[];
  /** Per strip place: the short names of its visible flags, in order. */
  marks: string[][];
  /** As given (ViewInputRow.offset): a tile at place p is frame p + offset + 1. */
  offset: number;
}

export interface SheetCheckView {
  /** Lines left to look at, set lines included. */
  count: number;
  unknownRows: number;
  heading: string;
  /** Under the heading when nothing is left to look at: what ran (DESIGN
   *  2026-12-27-066), or, when nothing ran, how to start a check (-068);
   *  null while lines show. */
  quiet: string | null;
  set: ViewLine[];
  rows: ViewRow[];
}

export interface ViewInputRow {
  id: string;
  name: string;
  /** Frames in the strip. */
  frames: number;
  unknown: boolean;
  /** Where the strip starts in the person's own numbering: 0 on Upload &
   *  Slice (each row counts from its frame 1); a tag's first frame in the
   *  editor, so lines and tiles name the timeline's frames. */
  offset?: number;
}

function rowLine(rowId: string, f: RowFlag, offset: number): ViewLine {
  const key = `${rowId}:${f.id}`;
  const shown = f.frames.map((p) => p + offset);
  switch (f.id) {
    case 'changed':
      return { key, flag: f.id, text: W.changed(shown), fix: 'editor', at: f.frames[0] };
    case 'barely-moves':
      return { key, flag: f.id, text: W.barelyMoves(f.type), fix: null };
    case 'size-jump':
      return { key, flag: f.id, text: W.sizeJump(f.frames[0] + offset, f.px, f.taller), fix: 'editor', at: f.frames[0] };
    case 'feet-drift':
      return { key, flag: f.id, text: W.feetDrift(f.px), fix: 'align', scope: rowId };
    case 'fill':
      return { key, flag: f.id, text: W.fill(shown), fix: 'editor', at: f.frames[0] };
    case 'leftover':
      return { key, flag: f.id, text: W.leftover(shown), fix: 'clean' };
    case 'off-palette':
      return { key, flag: f.id, text: W.offPalette(shown, f.colors), fix: 'snap' };
  }
}

function setLine(f: SetFlag, nameOf: (id: string) => string, offsetOf: (id: string) => number): ViewLine {
  if (f.id === 'feet-row' && f.apart !== undefined && f.rows.length === 2) {
    // Two animations: neither is blamed, and Align frames takes all frames.
    return { key: 'set:feet-row', flag: 'feet-row', text: W.feetRowPair(nameOf(f.rows[0].id), nameOf(f.rows[1].id), f.apart), fix: 'align' };
  }
  if (f.id === 'feet-row') {
    const rows = f.rows.map((r) => ({ name: nameOf(r.id), px: r.px, lower: r.lower }));
    return { key: 'set:feet-row', flag: 'feet-row', text: W.feetRow(rows), fix: 'align', ...(f.rows.length === 1 ? { scope: f.rows[0].id } : {}) };
  }
  // The limit is in the key: a line dismissed at one limit comes back at
  // another (AUDIT 2026-12-26-061 L2).
  return { key: `set:height:${f.limit}`, flag: 'height', text: W.height(f.limit, f.rows.map((r) => ({ name: nameOf(r.id), places: r.frames.map((p) => p + offsetOf(r.id)) }))), fix: null };
}

/** The panel's view: dismissed lines, their marks and their counts left out.
 *  `place` picks the hint for a sheet where nothing ran. */
export function buildView(rows: readonly ViewInputRow[], result: SheetCheckResult, dismissed: ReadonlySet<string>, place: 'upload' | 'editor' = 'upload'): SheetCheckView {
  const nameOf = (id: string) => rows.find((r) => r.id === id)?.name ?? id;
  const offsetOf = (id: string) => rows.find((r) => r.id === id)?.offset ?? 0;
  const set = result.set.map((f) => setLine(f, nameOf, offsetOf)).filter((l) => !dismissed.has(l.key));
  const heightShown = set.some((l) => l.flag === 'height');
  const out: ViewRow[] = rows.map((r) => {
    const flags = [...(result.rows.find((x) => x.id === r.id)?.flags ?? [])]
      .sort((a, b) => FLAG_ORDER.indexOf(a.id) - FLAG_ORDER.indexOf(b.id))
      .filter((f) => !dismissed.has(`${r.id}:${f.id}`));
    const marks: string[][] = Array.from({ length: r.frames }, () => []);
    const mark = (p: number, name: string) => {
      if (p >= 0 && p < r.frames && !marks[p].includes(name)) marks[p].push(name);
    };
    for (const f of flags) for (const p of f.frames) mark(p, W.short[f.id]);
    // The height flag names its frames, so it marks them, after the row's own.
    if (heightShown) for (const p of result.set.find((f) => f.id === 'height')?.rows.find((x) => x.id === r.id)?.frames ?? []) mark(p, W.heightShort);
    return { id: r.id, name: r.name, unknown: r.unknown, offset: r.offset ?? 0, lines: flags.map((f) => rowLine(r.id, f, r.offset ?? 0)), marks };
  });
  const count = set.length + out.reduce((n, r) => n + r.lines.length, 0);
  const unknownRows = rows.filter((r) => r.unknown).length;
  const nothingChecked = count === 0 && result.ran.length === 0;
  const quiet = count > 0 ? null : nothingChecked ? W.nothingChecked[unknownRows === 0 ? 'allTyped' : place] : W.quiet(result.ran);
  return { count, unknownRows, heading: W.heading(count, unknownRows, nothingChecked), quiet, set, rows: out };
}

/** FNV-1a over a string: a row's frames, to tell when they change. */
export function signature(parts: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const s of parts) {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x2c;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0') + ':' + parts.length;
}

/** FNV-1a over pixels, as hex: the editor's frames, for signature(). */
export function hashBytes(bytes: Uint8Array | Uint8ClampedArray): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0') + ':' + bytes.length;
}

/** "Not a problem" lasts until the row's frames change: the keys of rows whose
 *  signature moved are dropped, and every set key with them. */
export function keepDismissed(dismissed: ReadonlySet<string>, before: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): Set<string> {
  const moved = new Set([...now].filter(([id, sig]) => before.get(id) !== sig).map(([id]) => id));
  for (const id of before.keys()) if (!now.has(id)) moved.add(id);
  if (moved.size === 0) return new Set(dismissed);
  return new Set([...dismissed].filter((k) => !k.startsWith('set:') && !moved.has(k.slice(0, k.lastIndexOf(':')))));
}

/** A row's frames and type, to tell when they change ("Not a problem" lasts
 *  until then; a new type checks the row again). */
export function rowSignature(type: string, urls: readonly string[]): string {
  return signature([type, ...urls]);
}

/** Frames of one row at one size: smaller ones sit bottom center on the
 *  largest, where a sprite's feet are. */
type Picture = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
export function oneSize(frames: readonly Picture[]): Picture[] {
  if (frames.length === 0) return [];
  const w = Math.max(...frames.map((f) => f.width));
  const h = Math.max(...frames.map((f) => f.height));
  return frames.map((f) => {
    if (f.width === w && f.height === h) return f;
    const d = new Uint8ClampedArray(w * h * 4);
    const ox = (w - f.width) >> 1, oy = h - f.height;
    for (let y = 0; y < f.height; y++) d.set(f.data.subarray(y * f.width * 4, (y + 1) * f.width * 4), ((oy + y) * w + ox) * 4);
    return { width: w, height: h, data: d };
  });
}

// ── The editor's rows (DESIGN 2026-12-26-034, HQ -043) ──

export interface EditorRow {
  id: string;
  name: string;
  /** The row is a tag (else the one row of all frames). */
  tag: boolean;
  /** Timeline frames, from 0. */
  from: number;
  to: number;
  /** The row's own type: a group's from Upload & Slice, when it is set and
   *  is not the default Idle (HQ 2026-12-26-064). */
  type?: string | null;
  /** The row is a group opened from Upload & Slice. */
  group?: boolean;
}

/** An animation group opened in the editor from Upload & Slice. */
export interface EditorGroup {
  name: string;
  type: string;
  /** The sheet's hints name Idle (idleFromHints), as on Upload & Slice
   *  (AUDIT 2026-12-26-096 L1). */
  idleHinted?: boolean;
}

/** Each tag in range is a row; with none, one row of all frames, which is
 *  the group's when the editor was opened on one: its name, and its type by
 *  the same rule as a row's. */
export function editorRows(tags: readonly { name: string; from: number; to: number }[], frameCount: number, allFramesName: string, group: EditorGroup | null = null): EditorRow[] {
  if (frameCount < 1) return [];
  const inRange = tags.filter((t) => t.from >= 0 && t.from <= t.to && t.to < frameCount);
  if (inRange.length) return inRange.map((t, k) => ({ id: `tag:${k}:${t.from}-${t.to}:${t.name}`, name: t.name, tag: true, from: t.from, to: t.to }));
  return [{ id: 'all-frames', name: group?.name || allFramesName, tag: false, from: 0, to: frameCount - 1, type: group ? checkTypeFor(group.type, group.idleHinted ?? false, false) : null, group: !!group }];
}

/** The unknown line for an editor row: a tag's, a group's (DESIGN -069), or
 *  the one row of all frames. */
export function editorUnknownLine(row: EditorRow): string {
  if (row.tag) return W.editor.unknownTag;
  return row.group ? W.editor.unknownGroup : W.editor.unknownAll;
}

/** The row's type from its own name or group, before any "Check as". */
export function editorOwnType(row: EditorRow): string | null {
  return (row.tag ? tagType(row.name) : row.type) ?? null;
}

/** The type the editor checks a row as: its own, else "Check as". */
export function editorTypeOf(row: EditorRow, checkAs: ReadonlyMap<string, string>): string | null {
  return editorOwnType(row) ?? checkAs.get(row.id) ?? null;
}

/** A row's frames by name and pixels: a renamed tag, or changed pixels, is a change. */
export function editorRowSignature(row: EditorRow, frameKeys: readonly string[]): string {
  return signature([row.name, ...frameKeys.slice(row.from, row.to + 1)]);
}

/** The timeline frame of a strip place. */
export const editorFrameOf = (row: EditorRow, place: number) => row.from + place;

export type EditorFix = { kind: 'frame'; index: number; label: string } | { kind: 'snap'; label: string } | null;

/** The fixes the editor has: go to the frame, and Preview snap. */
export function editorFix(line: ViewLine, row: EditorRow | null): EditorFix {
  if (line.fix === 'editor' && row) {
    const index = editorFrameOf(row, line.at ?? 0);
    return { kind: 'frame', index, label: W.editor.goToFrame(index + 1) };
  }
  if (line.fix === 'snap') return { kind: 'snap', label: W.fix.snap };
  return null;
}

/** "Check as" on a row: the row checks again, and its "Not a problem"
 *  answers go with its old type. */
export function checkAsChange(checkAs: ReadonlyMap<string, string>, dismissed: ReadonlySet<string>, id: string, type: string): { checkAs: Map<string, string>; dismissed: Set<string> } {
  return {
    checkAs: new Map(checkAs).set(id, type),
    dismissed: new Set([...dismissed].filter((k) => !k.startsWith(`${id}:`))),
  };
}

/** "Height limit", kept in this browser like the project palette (DESIGN). */
export const HEIGHT_LIMIT_KEY = 'spritebrew_sheet_check_height_limit';
const HEIGHT_MAX = 4096;

/** What the box may hold: digits only, at most four (AUDIT -061 L3: "64px"
 *  showed a number the check was not using). */
export function heightBoxText(raw: string): string {
  return raw.replace(/\D+/g, '').slice(0, 4);
}

/** The limit when the person leaves the box or presses Enter (HQ -064, as
 *  DESIGN's size ticket settles sizes): empty is no limit; a number the box
 *  cannot take keeps the limit in use. */
export function settleHeightLimit(text: string, current: number | null): number | null {
  if (text.trim() === '') return null;
  return parseHeightLimit(text) ?? current;
}

/** What the box shows when the person leaves it: the limit in use. */
export function heightBoxShown(limit: number | null): string {
  return limit === null ? '' : String(limit);
}

/** What the box holds, as a limit: a whole number of px from 1, or none. */
export function parseHeightLimit(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= HEIGHT_MAX ? n : null;
}

export function readHeightLimit(storage: { getItem(key: string): string | null } | null): number | null {
  try {
    return parseHeightLimit(storage?.getItem(HEIGHT_LIMIT_KEY) ?? '');
  } catch {
    return null;
  }
}

/** Keeps the limit, or forgets it for none; false when the browser refuses. */
export function writeHeightLimit(storage: { setItem(key: string, value: string): void; removeItem?(key: string): void } | null, limit: number | null): boolean {
  try {
    if (!storage) return false;
    if (limit === null) storage.removeItem?.(HEIGHT_LIMIT_KEY);
    else storage.setItem(HEIGHT_LIMIT_KEY, String(limit));
    return true;
  } catch {
    return false;
  }
}
