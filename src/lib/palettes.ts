/**
 * ED-09, reusable and imported palettes (HQ 2026-11-30-130; DESIGN's words
 * 2026-11-30-132). Named palettes kept in this browser, HEX import and
 * export (one RRGGBB a line, as Lospec's .hex files), and recent colors for
 * blank art. Pure, no DOM; tested in node by scripts/editor-palettes-test.mjs.
 *
 * A saved palette is the one source of its order: its colors are kept as
 * written, #rrggbb, first to last. Colors are opaque here, as a .hex file is.
 */

import { hexToRgb } from './colorUtils';
import { cleanRows, rowsWithout } from './paletteRamps';

// ---- Words (drafts for HQ, C23; DESIGN 2026-11-30-132) ----
export const PALETTE_LABEL = 'Palette';
export const IMAGE_COLORS = 'Image colors';
export const RECENT_COLORS = 'Recent colors';
export const SAVE_AS_LABEL = 'Save as palette…';
/** With the project palette (P1, DESIGN's spec section 1) the import takes
 *  .gpl files too. */
export const IMPORT_LABEL = 'Import palette file (.hex, .gpl)…';
export const EXPORT_LABEL = 'Export HEX';
export const RENAME_LABEL = 'Rename…';
export const DELETE_LABEL = 'Delete palette…';
export const ADD_CURRENT_LABEL = 'Add current color';
export const REMOVE_LABEL = 'Remove from palette';
export const SAVED_NOTE = 'Palettes are saved in this browser.';
export const NAME_FIELD = 'Palette name';
export const PASTE_FIELD = 'Paste HEX colors, one per line';
export const CHOOSE_FILE = 'Choose a .hex or .gpl file';
/** Under the file chooser (DESIGN 2026-12-21-015): Lospec's own .hex download
 *  comes in here until its link field arrives, after Jan 14 (HQ 2026-12-21-012). */
export const LOSPEC_FILE_LINE = 'From Lospec? Download the palette as .hex and choose it here.';
/** Not in DESIGN's list: an empty paste or file (DESIGN 2026-11-30-139: yes). */
export const NOTHING_TO_IMPORT = 'There are no colors to import.';
/** AUDIT ED-09 r1 L1, L2; DESIGN 2026-11-30-148. */
export const NOT_KEPT_LINE = 'This browser did not keep the palette. Use Export HEX to keep a copy.';
export const NOT_SAVING_NOTE = 'This browser is not saving palettes. Use Export HEX to keep them.';
export const FILE_TOO_BIG = 'That file is too big to be a palette file. Nothing was imported.';
/** How long a palette's line shows: the longest asks the person to act
 *  ("Use Export HEX to keep a copy.", DESIGN 2026-11-30-148). */
export const PALETTE_LINE_MS = 5000;
/** A 256-color .hex file is under 2 KB, and a .gpl with names a few KB;
 *  a file over this is neither. */
export const HEX_FILE_MAX_BYTES = 16 * 1024;
/** Bad lines named in an import's error, and characters quoted from one. */
const BAD_LINES_SHOWN = 5;
const QUOTE_MAX = 40;

export function importedLine(n: number, name: string): string {
  return `Imported ${n} ${n === 1 ? 'color' : 'colors'} as "${name}".`;
}
export function deleteQuestion(name: string): string {
  return `Delete "${name}"? Your art keeps its colors.`;
}
export function swatchName(hex: string, current: boolean): string {
  return current ? `${hex}, current color` : hex;
}

/** A palette holds this many colors at most. */
export const PALETTE_MAX = 256;
/** Recent colors kept, the last used first. */
export const RECENT_MAX = 16;
export const PALETTES_KEY = 'spritebrew_palettes';
export const RECENT_KEY = 'spritebrew_recent_colors';

export interface SavedPalette {
  id: string;
  name: string;
  /** #rrggbb, in the palette's order. */
  colors: string[];
  /** Each color's name, in the same order, when the palette came from a
   *  .gpl file; '' for a color without one. Absent otherwise. */
  names?: string[];
  /** The palette's ramps (P5): rows of its colors by place, dark to light,
   *  each color in one row at most. Absent when it has none. */
  rows?: number[][];
}

/** The part of the browser's storage this module uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const HEX6 = /^#?([0-9a-fA-F]{6})$/;
const isHex6 = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c);

export type HexParse =
  | { ok: true; colors: string[] }
  | { ok: false; message: string; lines: number[] };

/** A .gpl read: its colors, each color's name ('' when none), and the file's
 *  own "Name:" line when it has one. */
export type GplParse =
  | { ok: true; colors: string[]; names: string[]; name: string | null }
  | { ok: false; message: string; lines: number[] };

/** A palette file or paste of either kind: `names` only for .gpl. */
export type PaletteParse =
  | { ok: true; colors: string[]; names?: string[]; name?: string | null }
  | { ok: false; message: string; lines: number[] };

/** Read a .hex file or a paste: one #RRGGBB or RRGGBB a line. Blank lines
 *  and spaces around a color are allowed; line numbers count every line.
 *  Any other line fails the whole import, as does more than PALETTE_MAX. */
export function parseHex(text: string): HexParse {
  const rows = text.split(/\r?\n/);
  const colors: string[] = [];
  const bad: { line: number; text: string }[] = [];
  rows.forEach((row, i) => {
    const t = row.trim();
    if (t === '') return;
    const m = HEX6.exec(t);
    if (m) colors.push(`#${m[1].toLowerCase()}`);
    else bad.push({ line: i + 1, text: t });
  });
  const refused = badLines(bad, 'a HEX color', 'HEX colors') ?? countRefused(colors.length);
  if (refused) return refused;
  return { ok: true, colors };
}

/** Read a .gpl palette (GIMP, Aseprite, Krita): a first line "GIMP Palette",
 *  then "R G B name" lines with values 0 to 255, separated by spaces or tabs.
 *  "#" comments, blank lines and "Key: value" lines are allowed ("Name:"
 *  names the palette); "Channels: RGBA", as Aseprite writes for a palette
 *  with alpha, makes each row "R G B A name": an entry with alpha 0 is a
 *  see-through slot, not a color, and is left out, and a partly clear one
 *  keeps its color. "Untitled", Aseprite's name for every color, is no name.
 *  Line numbers count every line. Any other line fails the whole import, as
 *  does more than PALETTE_MAX, as with .hex. */
export function parseGpl(text: string): GplParse {
  const rows = text.replace(/^\ufeff/, '').split(/\r?\n/);
  if ((rows[0] ?? '').trim() !== GPL_HEADER) {
    return { ok: false, message: GPL_NO_HEADER, lines: [1] };
  }
  const colors: string[] = [];
  const names: string[] = [];
  let name: string | null = null;
  let alpha = false;
  const bad: { line: number; text: string }[] = [];
  rows.forEach((row, i) => {
    if (i === 0) return;
    const t = row.trim();
    if (t === '' || t.startsWith('#')) return;
    const named = /^Name:\s*(.*)$/i.exec(t);
    if (named) {
      if (name === null && named[1].trim()) name = named[1].trim();
      return;
    }
    const channels = /^Channels:\s*(.*)$/i.exec(t);
    if (channels) {
      const c = channels[1].trim().toUpperCase();
      if (c === 'RGB' || c === 'RGBA') alpha = c === 'RGBA';
      else bad.push({ line: i + 1, text: t });
      return;
    }
    if (/^[A-Za-z][A-Za-z0-9 _-]*:/.test(t)) return;
    const m = alpha
      ? /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/.exec(t)
      : /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})()(?:\s+(.*))?$/.exec(t);
    const values = m ? [Number(m[1]), Number(m[2]), Number(m[3]), alpha ? Number(m[4]) : 255] : null;
    if (!m || !values || values.some((v) => v > 255)) {
      bad.push({ line: i + 1, text: t });
      return;
    }
    if (values[3] === 0) return;
    colors.push(`#${values.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    const nm = (m[5] ?? '').trim();
    names.push(/^untitled$/i.test(nm) ? '' : nm);
  });
  const refused = badLines(bad, 'a palette color', 'palette colors') ?? countRefused(colors.length);
  if (refused) return refused;
  return { ok: true, colors, names, name };
}

/** The import's one reader: a text whose first line is "GIMP Palette" is a
 *  .gpl, any other a .hex (or a paste of HEX colors). */
export function parsePaletteText(text: string): PaletteParse {
  const first = text.replace(/^\ufeff/, '').split(/\r?\n/, 1)[0]?.trim();
  return first === GPL_HEADER ? parseGpl(text) : parseHex(text);
}

/** A file's first line that makes it a .gpl. */
export const GPL_HEADER = 'GIMP Palette';
/** A file chosen as .gpl, or read as one, without that line. */
export const GPL_NO_HEADER = `This is not a GIMP palette: its first line must be "${GPL_HEADER}". Nothing was imported.`;

/** The words for lines that do not read, as Import HEX has always said them,
 *  with the kind of line named ("a HEX color", "a palette color"). */
function badLines(bad: { line: number; text: string }[], one: string, many: string): { ok: false; message: string; lines: number[] } | null {
  if (bad.length === 1) {
    const t = bad[0].text;
    const quoted = t.length > QUOTE_MAX ? `${t.slice(0, QUOTE_MAX)}\u2026` : t;
    return { ok: false, message: `Line ${bad[0].line}, "${quoted}", is not ${one}. Nothing was imported.`, lines: [bad[0].line] };
  }
  if (bad.length > 1) {
    const lines = bad.map((b) => b.line);
    const named = lines.slice(0, BAD_LINES_SHOWN).join(', ');
    const more = lines.length > BAD_LINES_SHOWN ? `, and ${lines.length - BAD_LINES_SHOWN} more` : '';
    return { ok: false, message: `${bad.length} lines are not ${many} (lines ${named}${more}). Nothing was imported.`, lines };
  }
  return null;
}
function countRefused(n: number): { ok: false; message: string; lines: number[] } | null {
  if (n === 0) return { ok: false, message: NOTHING_TO_IMPORT, lines: [] };
  if (n > PALETTE_MAX) return { ok: false, message: `A palette holds up to ${PALETTE_MAX} colors. This has ${n}.`, lines: [] };
  return null;
}

/** A .hex file: one rrggbb a line, in the palette's order. */
export function toHexFile(colors: string[]): string {
  return colors.map((c) => c.replace(/^#/, '').toLowerCase()).join('\n') + '\n';
}

/** "{name}.hex", with the characters a file name cannot hold replaced. */
export function hexFileName(name: string): string {
  const safe = name.trim().replace(/[/\\:*?"<>|]/g, '-');
  return `${safe || PALETTE_LABEL}.hex`;
}

/** "Palette {n}": the first number from one past the count not taken. */
export function defaultPaletteName(palettes: SavedPalette[]): string {
  const taken = new Set(palettes.map((p) => p.name));
  let n = palettes.length + 1;
  while (taken.has(`${PALETTE_LABEL} ${n}`)) n++;
  return `${PALETTE_LABEL} ${n}`;
}

export function newPaletteId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Each change returns a new list, or the same list when it changes nothing. */
export function addPalette(palettes: SavedPalette[], name: string, colors: string[], id: string = newPaletteId(), names?: string[]): SavedPalette[] {
  const n = name.trim();
  if (!n) return palettes;
  const kept = colors.map((c, i) => [c, names?.[i] ?? ''] as const).filter(([c]) => isHex6(c)).slice(0, PALETTE_MAX);
  const p: SavedPalette = { id, name: n, colors: kept.map(([c]) => c) };
  if (names && names.length === colors.length) p.names = kept.map(([, nm]) => nm);
  return [...palettes, p];
}
export function renamePalette(palettes: SavedPalette[], id: string, name: string): SavedPalette[] {
  const n = name.trim();
  if (!n || !palettes.some((p) => p.id === id)) return palettes;
  return palettes.map((p) => (p.id === id ? { ...p, name: n } : p));
}
export function deletePalette(palettes: SavedPalette[], id: string): SavedPalette[] {
  return palettes.some((p) => p.id === id) ? palettes.filter((p) => p.id !== id) : palettes;
}
/** Add a color last (opaque). A full palette, or a color that does not parse, changes nothing. */
export function addColor(palettes: SavedPalette[], id: string, hex: string): SavedPalette[] {
  const c = opaque(hex);
  const p = palettes.find((q) => q.id === id);
  if (!c || !p || p.colors.length >= PALETTE_MAX) return palettes;
  return palettes.map((q) => (q.id === id ? { ...q, colors: [...q.colors, c], ...(q.names ? { names: [...q.names, ''] } : {}) } : q));
}
export function removeColorAt(palettes: SavedPalette[], id: string, index: number): SavedPalette[] {
  const p = palettes.find((q) => q.id === id);
  if (!p || index < 0 || index >= p.colors.length) return palettes;
  return palettes.map((q) => {
    if (q.id !== id) return q;
    const { rows: _rows, ...rest } = q;
    void _rows;
    const rows = rowsWithout(q.rows, index);
    return { ...rest, colors: q.colors.filter((_, i) => i !== index), ...(q.names ? { names: q.names.filter((_, i) => i !== index) } : {}), ...(rows ? { rows } : {}) };
  });
}

/** The last used first, each once, RECENT_MAX at most, opaque. */
export function pushRecent(recent: string[], hex: string): string[] {
  const c = opaque(hex);
  if (!c) return recent;
  return [c, ...recent.filter((r) => r !== c)].slice(0, RECENT_MAX);
}

/** Which set the menu opens on: the image's own colors, or on blank art the
 *  recent ones when there are some. */
export function startView(imageColors: string[], recent: string[]): 'image' | 'recent' {
  return imageColors.length === 0 && recent.length > 0 ? 'recent' : 'image';
}

// ---- This browser's storage: never throws; what cannot be read is empty ----
/** This browser's palettes; `fallback` when its storage cannot be read at
 *  all (none, or blocked), [] when it holds none or nothing usable. */
export function readPalettes(storage: StorageLike | null, fallback: SavedPalette[] = []): SavedPalette[] {
  const raw = safeGet(storage, PALETTES_KEY);
  if (raw === undefined) return fallback;
  if (!raw) return [];
  try {
    const d = JSON.parse(raw);
    const list: unknown[] = d && d.v === 1 && Array.isArray(d.palettes) ? d.palettes : [];
    return list.filter((p): p is SavedPalette => {
      if (!p || typeof p !== 'object') return false;
      const q = p as Record<string, unknown>;
      return typeof q.id === 'string' && typeof q.name === 'string' && q.name.trim() !== ''
        && Array.isArray(q.colors) && q.colors.length <= PALETTE_MAX && q.colors.every(isHex6);
    }).map((p) => {
      const out: SavedPalette = { id: p.id, name: p.name, colors: [...p.colors] };
      const nm: unknown = (p as unknown as Record<string, unknown>).names;
      if (Array.isArray(nm) && nm.length === p.colors.length && nm.every((x) => typeof x === 'string')) out.names = [...nm];
      const rows = cleanRows((p as unknown as Record<string, unknown>).rows, p.colors.length);
      if (rows) out.rows = rows;
      return out;
    });
  } catch {
    return [];
  }
}
export function writePalettes(storage: StorageLike | null, palettes: SavedPalette[]): boolean {
  return safeSet(storage, PALETTES_KEY, JSON.stringify({ v: 1, palettes }));
}
export function readRecent(storage: StorageLike | null, fallback: string[] = []): string[] {
  const raw = safeGet(storage, RECENT_KEY);
  if (raw === undefined) return fallback;
  if (!raw) return [];
  try {
    const d = JSON.parse(raw);
    return Array.isArray(d) ? d.filter(isHex6).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
export function writeRecent(storage: StorageLike | null, recent: string[]): boolean {
  return safeSet(storage, RECENT_KEY, JSON.stringify(recent));
}

function opaque(hex: string): string | null {
  const c = hexToRgb(hex);
  if (!c) return null;
  return `#${c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
/** The stored text, null when there is none, undefined when it cannot be read. */
function safeGet(storage: StorageLike | null, key: string): string | null | undefined {
  try {
    return storage ? storage.getItem(key) : undefined;
  } catch {
    return undefined;
  }
}
function safeSet(storage: StorageLike | null, key: string, value: string): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
