/**
 * The words of the editor's one Clean for pink, the other key colors and
 * white, and of what it marks (DESIGN's ticket leftover-on-open, draft 6:
 * sections 3, 7, 8, 8.2 and 8.3; HQ 2026-12-30-086). Pure.
 */
import { frameListWords } from './resultCheckCard';
import { pixelsWord } from './keyResidue';

/** The second press, for everything marked, in every frame. */
export const CLEAN_MARKED_TOO = 'Clean the marked pixels too';
/** The one Clean's card (section 7). */
export const CLEAN_ALL_CARD = 'Removes bits of the old background left around the sprite: pink, green, blue, cyan or white.';
/** Pressed with nothing found (section 7). */
export const NOTHING_FOUND_LINE = 'Nothing cleaned. It looks for pink, green, blue or cyan specks and white patches at the outside of your sprite. For a patch it missed, use Erase area.';
/** Said in place of the after-Clean line when the picture changed while Clean read it (section 8.2). */
export const CHANGED_WHILE_LINE = 'The picture changed while Clean was working, so nothing was cleaned. Press it again.';
/** The marks badge (section 7). */
export const SHOWING_LEFTOVER = 'Showing: leftover background';
export const NOTHING_MARKED = 'Leftover background: nothing marked';
/** Fix and check's line, one button now (section 7). */
export const FIX_AND_CHECK_LINE = 'For a patch it misses, use Erase area or Magic fix.';

const framesWord = (n: number) => `${n} ${n === 1 ? 'frame' : 'frames'}`;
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
