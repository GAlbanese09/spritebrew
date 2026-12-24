// The sheet check's words (DESIGN, design/sheet-check-words.md, draft 1,
// e4d7d46a; approved by HQ 2026-12-24-059). Shared with the 8-direction
// set's grid later, and with the result card for "barely moves".

export const SHEET_CHECK_WORDS = {
  button: 'Check this sheet',
  heading: (n: number) => (n === 0 ? 'Nothing flagged' : `${n} to look at`),
  showFlaggedOnly: 'Show flagged only',
  notAProblem: 'Not a problem',
  heightLabel: 'Height limit',
  heightUnit: 'px',
  heightHint: 'Frames taller than this are flagged. Leave it empty for no limit.',
  /** Barely moves: {type} is the row's type in lower case (walk, run,
   *  attack, jump, destroy, death), or the card's action name. */
  barelyMovesShort: 'barely moves',
  barelyMoves: (type: string) => `This ${type} hardly changes from frame to frame, so it may not read as a ${type} in your game.`,
} as const;
