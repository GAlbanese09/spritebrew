// The sheet check's words (DESIGN, design/sheet-check-words.md, draft 1,
// e4d7d46a, approved by HQ 2026-12-24-059; the unknown row's words, DESIGN
// 2026-12-26-020, approved by HQ 2026-12-26-022). Shared with the
// 8-direction set's grid later, and with the result card for "barely moves".
// The card's two lines and its frame list are reused word for word.

import { frameListWords, lineFor } from '@/lib/resultCheckCard';
import type { RanId } from '@/lib/sheetCheck';

/** The card's words for check 2, kept here since the narrower card no longer
 *  shows it (HQ 2026-12-27-018 item 2); the same words DESIGN wrote. */
const CHANGED_TILE = 'may show a different character';

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
/** "a", "a and b", "a, b and c". */
/** What the check never looks for (DESIGN 2026-12-27-066): white patches
 *  are the ten runs' misses, and specks are wave 2. */
const NEVER_LOOKS = 'It does not look for white patches or stray marks.';
const andList = (items: readonly string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
/** Strip places (0-based) as the card words them: "frames 1 to 3". */
const framesOf = (places: readonly number[]) => frameListWords(places.map((p) => p + 1));
/** "has" for one frame, "have" for more: DESIGN's "{Frames} have" read for one frame. */
const has = (places: readonly number[]) => (new Set(places).size === 1 ? 'has' : 'have');

export type SheetFlagId = 'changed' | 'barely-moves' | 'size-jump' | 'feet-drift' | 'leftover' | 'fill' | 'off-palette';

export const SHEET_CHECK_WORDS = {
  button: 'Check this sheet',
  /** "3 to look at", "Nothing flagged", or "Nothing checked" when no check
   *  ran (DESIGN 2026-12-27-068), then the rows with no type (DESIGN -064,
   *  HQ -065): a row checked as idle has one. */
  heading: (n: number, unknownRows = 0, nothingChecked = false) => {
    const head = nothingChecked ? 'Nothing checked' : n === 0 ? 'Nothing flagged' : `${n} to look at`;
    return unknownRows > 0 ? `${head} · ${plural(unknownRows, 'row', 'rows')} without a type` : head;
  },
  /** Under "Nothing flagged" only, muted (DESIGN 2026-12-27-066, HQ -065):
   *  what looked at this sheet, from the check's own list, then what it never
   *  looks for, so "nothing flagged" is about those things and no more. */
  checkedFor: {
    changed: 'a different character',
    'barely-moves': 'frames that barely move',
    'size-jump': 'size jumps',
    leftover: 'leftover background color',
    'off-palette': 'colors outside the project palette',
    'feet-row': 'the feet row',
    height: 'the height limit',
  } as Record<RanId, string>,
  quiet: (ran: readonly RanId[]): string | null =>
    ran.length ? `Checked for ${andList(ran.map((id) => SHEET_CHECK_WORDS.checkedFor[id]))}. ${NEVER_LOOKS}` : null,
  /** In the quiet line's place when no check ran (DESIGN 2026-12-27-068):
   *  how to give it something to look at, by the page's own controls. */
  nothingChecked: {
    upload: `Set a row's type or a project palette to check this sheet. ${NEVER_LOOKS}`,
    editor: `Use "Check as" on a row, or set a project palette, to check this sheet. ${NEVER_LOOKS}`,
    /** Every row has a type, and none gets a check (one frame, or a picture
     *  of over 1024 colors): the one setting that still helps (DESIGN
     *  2026-12-27-086, AUDIT -080 SC12-L1). */
    allTyped: `No check applies to these rows as they are. Set a project palette to check their colors. ${NEVER_LOOKS}`,
  },
  showFlaggedOnly: 'Show flagged only',
  notAProblem: 'Not a problem',
  heightLabel: 'Height limit',
  heightUnit: 'px',
  heightHint: 'Frames taller than this are flagged. Leave it empty for no limit.',
  /** Under a row whose type was only the default Idle: not a flag. It names
   *  both checks a type turns on; "Check as idle" turns on the second (DESIGN
   *  2026-12-27-064, HQ -065). */
  unknownRow: 'This row\'s type was not given, so it was not checked for motion or for a different character. Set its type to check it, or check it as idle.',
  checkAsIdle: 'Check as idle',
  /** The editor (DESIGN 2026-12-26-034, approved by HQ 2026-12-26-043): it keeps
   *  tags but does not show them, so its lines point at nothing to rename. */
  editor: {
    unknownTag: 'This tag\'s name is not an action, so it was not checked for motion or for a different character.',
    unknownAll: 'These frames have no tag, so they were not checked for motion or for a different character.',
    /** A group opened from Upload & Slice and left at the default Idle
     *  (DESIGN 2026-12-26-069, a draft until HQ approves it). */
    unknownGroup: 'This group\'s type was not given, so it was not checked for motion or for a different character.',
    allFrames: 'All frames',
    checkAs: 'Check as',
    /** Each item says the whole thing (HQ 2026-12-26-043). */
    checkAsItem: (type: string) => `Check as ${type}`,
    goToFrame: (n: number) => `Go to frame ${n}`,
    close: 'Close',
  },
  /** The tile's label: "Frame 5" or "Frame 5, size jump and off palette". */
  tile: (place: number, shortNames: readonly string[]) => (shortNames.length ? `Frame ${place + 1}, ${andList(shortNames)}` : `Frame ${place + 1}`),
  short: {
    changed: 'different character',
    'barely-moves': 'barely moves',
    'size-jump': 'size jump',
    'feet-drift': 'feet drift',
    leftover: 'leftover background',
    /** The same name, so a frame both rules mark shows it once (DESIGN 2026-12-27-086). */
    fill: 'leftover background',
    'off-palette': 'off palette',
  } as Record<SheetFlagId, string>,
  /** The height flag's tile label (DESIGN 2026-12-26-034, HQ -043): it names
   *  its frames, so it marks them. The feet row marks none. */
  heightShort: 'over height limit',
  /** Barely moves: {type} is the row's type in lower case (walk, run,
   *  attack, jump, destroy, death), or the card's action name. */
  barelyMovesShort: 'barely moves',
  barelyMoves: (type: string) => `This ${type} hardly changes from frame to frame, so it may not read as a ${type} in your game.`,
  changed: (places: readonly number[]) => `${capital(framesOf(places))} ${CHANGED_TILE}.`,
  sizeJump: (place: number, px: number, taller: boolean) => `Frame ${place + 1} is ${px} px ${taller ? 'taller' : 'shorter'} than the frames beside it.`,
  feetDrift: (px: number) => `The feet move up and down by ${px} px across this loop.`,
  leftover: (places: readonly number[]) => `${capital(framesOf(places))} still ${has(places)} bits of the old background.`,
  /** The card's rule on a sheet, in the card's own line (HQ 2026-12-27-036,
   *  DESIGN -086): one voice on both pages. */
  fill: (places: readonly number[]) => lineFor('leftover', places.map((p) => p + 1)),
  offPalette: (places: readonly number[], colors: number) => `${capital(framesOf(places))} ${has(places)} ${plural(colors, 'color', 'colors')} outside the project palette.`,
  /** The set's feet row: one animation by name and how far, or two or more. */
  feetRow: (rows: readonly { name: string; px: number; lower: boolean }[]) =>
    rows.length === 1
      ? `The feet in ${rows[0].name} sit ${rows[0].px} px ${rows[0].lower ? 'lower' : 'higher'} than in the other animations.`
      : `The feet in ${andList(rows.map((r) => r.name))} sit on a different row from the other animations.`,
  /** The feet row with exactly two animations, in sheet order: both named,
   *  neither blamed (REV 2026-12-27-005 L3, HQ -007; DESIGN 2026-12-27-009,
   *  a draft until HQ approves it). */
  feetRowPair: (a: string, b: string, px: number) => `The feet in ${a} and ${b} sit on rows ${px} px apart.`,
  /** The set's height: the limit stays in the line. */
  height: (limit: number, rows: readonly { name: string; places: readonly number[] }[]) => {
    const n = rows.reduce((k, r) => k + r.places.length, 0);
    const where = andList(rows.map((r) => `${r.name} (${framesOf(r.places)})`));
    return `${n === 1 ? '1 frame is' : `${n} frames are`} taller than ${limit} px: ${where}.`;
  },
  fix: {
    editor: 'Open in the editor',
    align: 'Align frames',
    clean: 'Clean leftover background',
    snap: 'Snap to project palette',
  },
} as const;
