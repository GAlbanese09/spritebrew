// Room to move's words (design/tickets/animate-headroom.md, Part 1, with
// DESIGN 2026-12-03-026): the character size in step 2, under Action, and
// what Auto-Prep and the character card say about it. Pure strings, so the
// offline test (scripts/animate-headroom-test.mjs) pins every one.

import { copyWords, shrinkWords, type Anchor, type PixelFit } from './pixelFit';

export const ROOM_TO_MOVE_LABEL = 'Room to move';

export const ROOM_TO_MOVE_HELP =
  'Leave room for jumps, swings and effects. The frame size and the cost stay the same.';

/** "Where it stands" (headroom Part 2; DESIGN 2026-12-08-012): the switch
 *  under Room to move, and its two parts in order. */
export const WHERE_IT_STANDS_LABEL = 'Where it stands';

export const WHERE_IT_STANDS_OPTIONS: readonly (readonly [Anchor, string])[] = [
  ['center', 'Centered'],
  ['ground', 'On the ground'],
];

/** Under the switch, amber, after a move of a character with no base could
 *  not be made (its picture could not be decoded): the switch keeps its
 *  setting and this says where the picture still stands (DESIGN
 *  2026-12-08-030 2), and names the two presses that try again, since a
 *  press on the side already pressed does nothing (AUDIT 2026-12-08-060
 *  L2), spelled as the switch spells them (REV 2026-12-08-107 REV-L1), in
 *  DESIGN's words (2026-12-09-024). */
export function unmovedLine(wanted: Anchor): string {
  return wanted === 'ground'
    ? 'The picture could not be moved, so it is still centered. To try again, press Centered, then On the ground.'
    : 'The picture could not be moved, so it is still on the ground. To try again, press On the ground, then Centered.';
}

/** The slider's value. The slider sets a ceiling, so it says "up to"; the
 *  "Used" line says why the figure may be smaller (DESIGN 2026-12-23-013,
 *  section 4). */
export function sizeValueText(pct: number): string {
  return `up to ${Math.min(pct, 100)}% of the frame`;
}

/** Auto-Prep's "Character size" detail row, read only: the size the figure
 *  is drawn at and how it got there (whole pixels, DESIGN 2026-12-03-109
 *  3.2), ", on the ground" when it stands there (DESIGN 2026-12-08-012),
 *  then the setting when they differ. Before any fit, the setting. */
export function characterSizeDetail(fit: PixelFit | null, pct: number): string {
  if (!fit) return `up to ${Math.min(pct, 100)}% of the frame, set in step 2`;
  // An edited copy of a shrunk picture says the shrink first, then the
  // scale (DESIGN 2026-12-04-020).
  const drawn = fit.copy
    ? `${fit.usedPct}% of the frame: ${copyWords(fit.copy.k)}${fit.mode === 'down' ? `, shrunk ${shrinkWords(fit.k)}` : ` at ${fit.k}x`}`
    : `${fit.usedPct}% of the frame, ${fit.mode === 'down' ? `shrunk ${shrinkWords(fit.k)}` : fit.k === 1 ? 'at its own pixel size' : `at ${fit.k}x`}`;
  const base = fit.grounded ? `${drawn}, on the ground` : drawn;
  return fit.usedPct === pct ? base : `${base}. Room to move is ${pct}%.`;
}

/** Under Room to move's value, after Use This, when the figure is drawn at a
 *  size other than the setting, or shrunk (DESIGN -109 3.1). Amber for a
 *  shrink, which drops pixels: said whenever the image that will be sent is
 *  one (HQ -111), even after a size change it was not re-fitted for (a
 *  character with pixel edits, whose card offers Prepare at). Nothing for a
 *  character of another frame size (the bar's size warning says it), and no
 *  other line while the plan belongs to another setting (a re-fit on its way,
 *  or a fresh prep the card asks for), since "the largest size" would no
 *  longer be true. */
export function usedLine(fit: PixelFit | null, pct: number, frame: number): { text: string; amber: boolean } | null {
  if (!fit || fit.frame !== frame) return null;
  // Pixel edits made on a shrunk picture: the upload's pixels are gone
  // whatever this fit does (AUDIT 2026-12-04-005 L1; DESIGN -020). The
  // frame that holds the upload is picked under More settings, and the
  // card then offers "Prepare at FxF" on the upload.
  if (fit.copy) {
    const keep = fit.copy.keepFrame;
    const how = keep === null
      ? ''
      : keep <= fit.frame
        ? ' To keep every pixel, start again from the upload. Your edits will not carry over.'
        : ` To keep every pixel, pick ${keep} under More settings, then press Prepare at ${keep}x${keep}. Your edits will not carry over.`;
    return { text: `Used: ${fit.usedPct}%. Your edits are on ${copyWords(fit.copy.k)}, so some of the upload's pixels are gone.${how}`, amber: true };
  }
  if (fit.mode === 'down') {
    const keep = fit.betterFrame ? ` Pick ${fit.betterFrame} under More settings to keep every pixel.` : '';
    return {
      text: `Used: ${fit.usedPct}%. This picture is bigger than the ${fit.frame} frame, so it is shrunk ${shrinkWords(fit.k)} and some pixels are dropped.${keep}`,
      amber: true,
    };
  }
  if (fit.pct !== pct || fit.usedPct === pct) return null;
  // Larger than the setting at its own pixel size: the picture's own size
  // stops it, since any smaller would drop pixels (design/forms-after-jan30.md
  // item B; HQ 2026-12-26-021).
  if (fit.usedPct > pct && fit.k === 1) {
    const room = fit.betterFrame ? ` For more room, pick ${fit.betterFrame} under More settings.` : ' For more room, start from a smaller picture.';
    return { text: `Used: ${fit.usedPct}%. At its own pixel size this picture fills ${fit.usedPct}% of the frame, and any smaller would drop pixels.${room}`, amber: false };
  }
  // Larger than the setting at 2x or more: the fit is the largest whole scale
  // within one slider step over the setting, and a smaller whole size exists
  // (DESIGN 2026-12-26-031). Nothing follows when no larger frame helps.
  if (fit.usedPct > pct) {
    const room = fit.betterFrame ? ` For more room, pick ${fit.betterFrame} under More settings.` : '';
    return { text: `Used: ${fit.usedPct}%. At ${fit.k}x this picture fills ${fit.usedPct}% of the frame, the largest whole-pixel size within one slider step of your ${pct}%.${room}`, amber: false };
  }
  return { text: `Used: ${fit.usedPct}%, the largest size that keeps every pixel whole.`, amber: false };
}

/** In "Check your character", under the size line, while the fit on display
 *  is a shrink: the same amber line as under Room to move (DESIGN
 *  2026-12-23-013, section 4; HQ -015). Only the plain shrink: the copy's
 *  line names "Prepare at", which is on the character card, not in the
 *  panel. */
export function prepShrinkLine(fit: PixelFit | null | undefined, pct: number, frame: number): string | null {
  if (!fit || fit.copy || fit.mode !== 'down') return null;
  const line = usedLine(fit, pct, frame);
  return line && line.amber ? line.text : null;
}

/** Under Auto-Prep's size line, when the size is under 100. */
export function roomToMoveStepOneLine(pct: number): string {
  return `Room to move: ${pct}% of the frame. Change it in step 2.`;
}

/** Under the slider. */
export function suggestedLine(actionName: string, pct: number): string {
  return `Suggested for ${actionName}: ${pct}%`;
}

/** The Suggested line's button (and its accessible name). */
export function suggestionButtonLabel(pct: number): string {
  return `Use ${pct}%`;
}

/** On the character card, when the size asks for a fresh prep: the size it
 *  was prepared at, when known (a character kept from before Room to move
 *  has none). */
export function cardSizeLine(preparedPct: number | undefined, roomPct: number): string {
  return preparedPct === undefined
    ? `Room to move is set to ${roomPct}%.`
    : `Prepared at ${preparedPct}%. Room to move is set to ${roomPct}%.`;
}

/** The card's button for that fresh prep. */
export function prepareAtLabel(pct: number): string {
  return `Prepare at ${pct}%`;
}

/** Under the motion box while it holds exactly Jump's filled-in words: what
 *  the words do, and the start-picture tip (DESIGN 2026-12-11-038). The tip
 *  says only "works best": on the new words a mid-step picture also gave one
 *  jump (PILOT 2026-12-11-066, DESIGN -067). It names the background, the prep
 *  card's own control: a start picture with its background kept swung instead
 *  of jumping (PILOT 2026-12-14-077 J-5; DESIGN -080, HQ -081). */
export const JUMP_FILLED_LINE =
  'Filled in for Jump: it asks for one jump that lands. Works best from a standing picture with its background removed.';
