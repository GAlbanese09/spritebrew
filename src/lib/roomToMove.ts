// Room to move's words (design/tickets/animate-headroom.md, Part 1, with
// DESIGN 2026-12-03-026): the character size in step 2, under Action, and
// what Auto-Prep and the character card say about it. Pure strings, so the
// offline test (scripts/animate-headroom-test.mjs) pins every one.

export const ROOM_TO_MOVE_LABEL = 'Room to move';

export const ROOM_TO_MOVE_HELP =
  'Leave room for jumps, swings and effects. The frame size and the cost stay the same.';

/** The slider's value. */
export function sizeValueText(pct: number): string {
  return pct >= 100 ? '100%, fills the frame' : `${pct}% of the frame`;
}

/** Auto-Prep's "Character size" detail row, read only. */
export function characterSizeDetail(pct: number): string {
  return pct >= 100 ? '100%, fills the frame' : `${pct}% of the frame, set in step 2`;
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

/** Under the motion box while it holds exactly Jump's filled-in words. */
export const JUMP_FILLED_LINE =
  'Filled in for Jump: it helps your character leave the ground. Change it or clear it.';
