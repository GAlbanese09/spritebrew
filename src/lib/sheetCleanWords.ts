/**
 * The words of the editor's one Clean for pink, the other key colors and
 * white, and of what it marks (DESIGN's ticket leftover-on-open, draft 6:
 * sections 3, 7, 8, 8.2 and 8.3; HQ 2026-12-30-086). Pure.
 */
import { frameListWords } from './resultCheckCard';
import { pixelsWord, type KeyName } from './keyResidue';
import { leftKeysLine } from './editorLeftover';

/** The second press, for everything marked, in every frame. */
export const CLEAN_MARKED_TOO = 'Clean the marked pixels too';
/** The one Clean's card (section 7). */
export const CLEAN_ALL_CARD = 'Removes bits of the old background left around the sprite: pink, green, blue, cyan or white.';
/** Pressed with nothing found (section 7). */
export const NOTHING_FOUND_LINE = 'Nothing cleaned. It looks for pink, green, blue or cyan specks and white patches at the outside of your sprite. For a patch it missed, use Erase area.';
/** Said in place of the after-Clean line when the picture changed while Clean read it (section 8.2), the card's words too. */
export { CHANGED_WHILE_LINE } from './resultCheckCard';
/** The marks badge (section 7). */
export const SHOWING_LEFTOVER = 'Showing: leftover background';
export const NOTHING_MARKED = 'Leftover background: nothing marked';
/** Fix and check's line, one button now (section 7). */
export const FIX_AND_CHECK_LINE = 'For a patch it misses, use Erase area or Magic fix.';

const framesWord = (n: number) => `${n} ${n === 1 ? 'frame' : 'frames'}`;

/** What a screen reader hears of the marks (section 8.4.1): "48 pixels marked in 3 frames.", "1 pixel", "1 frame". */
export function markedCountLine(pixels: number, frames: number): string {
  return `${frameMarkedWords(pixels)} in ${framesWord(frames)}.`;
}
/** The marks badge's name with marks (section 8.4.1): "Showing: leftover background, 48 pixels marked in 3 frames". */
export function showingMarkedName(pixels: number, frames: number): string {
  return `${SHOWING_LEFTOVER}, ${markedCountLine(pixels, frames).slice(0, -1)}`;
}
/** A marked frame's tile adds its count to its name (section 8.4.1): "12 pixels marked". */
export function frameMarkedWords(pixels: number): string {
  return `${pixels} ${pixels === 1 ? 'pixel' : 'pixels'} marked`;
}
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "Cleaned 1,284 pixels in 12 frames." (section 3). */
export function cleanedInFramesLine(pixels: number, frames: number): string {
  return `Cleaned ${pixelsWord(pixels)} in ${framesWord(frames)}.`;
}

/** "White was taken in frames 5 and 9." (section 7), frames from 1. */
export function whiteTakenLine(frames: readonly number[]): string {
  return frames.length === 0 ? '' : `White was taken in ${frameListWords(frames)}.`;
}

/** Section 8's line when anything is marked; the plainer white form when only white is. */
export function markedLine(frames: readonly number[], whiteOnly: boolean): string {
  const where = frameListWords(frames);
  return whiteOnly
    ? `White near the edge in ${where} may be part of your art, so it was left and marked.`
    : `Some pixels near your character in ${where} may be part of your art, so they were left and marked.`;
}

/** Section 8.3's lead form, when the marked pixels outnumber the ones Clean took. */
export function leadLine(frames: readonly number[], whiteOnly: boolean): string {
  const where = frameListWords(frames);
  return whiteOnly
    ? `Some white near your character in ${where} was left and marked, because it may be part of your art. If it isn't, clean it too.`
    : `Some pixels near your character in ${where} were left and marked, because they may be part of your art. If they aren't, clean them too.`;
}

/** Section 8.3's second, smaller sentence: what already happened. Empty when nothing was cleaned. */
export function leadAfterLine(pixels: number): string {
  if (pixels <= 0) return '';
  return `${capital(pixelsWord(pixels))} ${pixels === 1 ? 'was' : 'were'} cleaned.`;
}

/** After the second press: "Cleaned 61 more pixels in 8 frames." */
export function cleanedMoreLine(pixels: number, frames: number): string {
  return `Cleaned ${pixels.toLocaleString('en-US')} more ${pixels === 1 ? 'pixel' : 'pixels'} in ${framesWord(frames)}.`;
}

/** Whether the lead form applies: the marked pixels outnumber the ones Clean took (section 8.3). */
export function leadsWithMarked(marked: number, taken: number): boolean {
  return marked > taken;
}

/** What a Clean did, as the line needs it (frames count from 1). */
export interface CleanLineInput {
  pixels: number;
  frames: number;
  whiteFrames: readonly number[];
  marked: number;
  markedFrames: readonly number[];
  whiteOnly: boolean;
  /** Green, blue or cyan left as art. */
  left: readonly KeyName[];
  /** Whether the Clean made a step of its own. */
  took: boolean;
}

/** The line after Clean: its words, a smaller second sentence, which kind of
 *  "Clean the marked pixels too" it has (none, the main one, a plain one),
 *  and whether "Undo cleaning" is there. */
export interface CleanLine {
  text: string;
  after: string;
  marked: 'main' | 'plain' | null;
  undo: boolean;
}

/**
 * The line after Clean (sections 3, 7, 8 and 8.3), or after the second
 * press when `more` is given ("Cleaned 61 more pixels in 8 frames.").
 * - Marked more than taken: the lead form, the second press the main button.
 * - Marked, taken more: what was cleaned, where white went, what was marked.
 * - Nothing marked: what was cleaned, or that nothing was found.
 */
export function cleanLine(d: CleanLineInput, more: { pixels: number; frames: number } | null = null): CleanLine {
  if (more) return { text: cleanedMoreLine(more.pixels, more.frames), after: '', marked: null, undo: true };
  const cleaned = d.pixels > 0 ? [cleanedInFramesLine(d.pixels, d.frames), whiteTakenLine(d.whiteFrames)] : [];
  const left = d.left.length > 0 ? [leftKeysLine(d.left)] : [];
  if (d.marked > 0 && leadsWithMarked(d.marked, d.pixels)) {
    return { text: leadLine(d.markedFrames, d.whiteOnly), after: leadAfterLine(d.pixels), marked: 'main', undo: d.took };
  }
  if (d.marked > 0) {
    return { text: [...cleaned, markedLine(d.markedFrames, d.whiteOnly), ...left].filter(Boolean).join(' '), after: '', marked: 'plain', undo: d.took };
  }
  if (d.pixels > 0) return { text: [...cleaned, ...left].filter(Boolean).join(' '), after: '', marked: null, undo: d.took };
  return { text: d.left.length > 0 ? `Nothing cleaned. ${leftKeysLine(d.left)}` : NOTHING_FOUND_LINE, after: '', marked: null, undo: false };
}
