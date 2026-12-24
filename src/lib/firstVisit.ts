// The first visit leads to Generate (DESIGN design/first-visit.md, with HQ
// 2026-12-24-104's two changes). The sign-up welcome window's words and the
// home page's count, every number from the reward or the constants and
// Retro Arcade's cost, and the small decisions the window makes about focus,
// kept pure so the offline test (scripts/first-visit-test.mjs) pins them.

import { getStyleById } from './styleRegistry';

/** Retro Arcade, the default style a new account can afford (affordableStyle.ts). */
const RETRO_ARCADE_ID = 'fast-retro';

export const WELCOME_HEADING = 'Welcome to SpriteBrew';
export const FIRST_SPRITE_LABEL = 'Make your first sprite';
export const MAYBE_LATER_LABEL = 'Maybe later';
/** Where the main button leads, and the field it puts the person in. */
export const GENERATE_PATH = '/generate';
export const FIRST_FIELD_ID = 'create-prompt';
/** How long the window waits for /generate's first field before giving up quietly. */
export const FIRST_FIELD_WAIT_MS = 3000;

/** How many Retro Arcade sprites `tokens` buys, rounded down (0 if the cost is unknown). */
export function retroCount(tokens: number): number {
  const cost = getStyleById(RETRO_ARCADE_ID)?.tokenCost ?? 0;
  if (!(cost > 0) || !(tokens > 0)) return 0;
  return Math.floor(tokens / cost);
}

/** "3 Retro Arcade sprites", "1 Retro Arcade sprite". */
export function retroSprites(n: number): string {
  return `${n} Retro Arcade ${n === 1 ? 'sprite' : 'sprites'}`;
}

/** The welcome window's body, from the reward's own amount: a grant is not
 *  always the full bonus, and the daily reward on the same visit raises the
 *  balance, so it says "Here are", never "You have" (HQ 2026-12-24-104).
 *  Under one Retro Arcade sprite, "enough for ..." is left out. */
export function welcomeBody(amount: number): string {
  const n = retroCount(amount);
  const tokens = `${amount} ${amount === 1 ? 'token' : 'tokens'}`;
  const enough = n >= 1 ? `, enough for ${retroSprites(n)}` : '';
  return `Here are ${tokens}${enough}. Describe a character, press Generate, and see what comes back.`;
}

/** On arrival at /generate, what the window does with focus: the first field
 *  when it is there; the page's main heading when the page has shown its tabs
 *  without it (another tab is open); otherwise wait, and give up quietly once
 *  the wait is over. */
export type ArrivalFocus = 'field' | 'heading' | 'wait' | 'give-up';
export function arrivalFocus(s: { hasField: boolean; hasTabs: boolean; waitedMs: number }): ArrivalFocus {
  if (s.hasField) return 'field';
  if (s.hasTabs) return 'heading';
  return s.waitedMs >= FIRST_FIELD_WAIT_MS ? 'give-up' : 'wait';
}

/** While "Make your first sprite" takes the person to /generate: where they
 *  are going, and the page they left. */
export interface Held {
  for: string | null;
  from: string | null;
}

/** The queue waits while the person is still on the page they left, and
 *  goes on at the next page, whichever it is. */
export function queueWaits(h: Held, pathname: string): boolean {
  return h.for !== null && pathname !== h.for && pathname === h.from;
}

/** At a page change after the main button: whether the hold ends, whether
 *  focus goes to the first field now (on /generate), and whether the pending
 *  focus is dropped (the person went somewhere else). */
export function arrivalStep(h: Held, pathname: string, focusPending: boolean): { release: boolean; focusNow: boolean; dropFocus: boolean } {
  const release = h.from !== null && pathname !== h.from;
  if (!focusPending) return { release, focusNow: false, dropFocus: false };
  if (pathname === GENERATE_PATH) return { release, focusNow: true, dropFocus: true };
  return { release, focusNow: false, dropFocus: release };
}

/** Tab and Shift+Tab inside the window: the next control, wrapping round. */
export function trapStep(index: number, count: number, back: boolean): number {
  if (count < 1) return -1;
  if (index < 0 || index >= count) return back ? count - 1 : 0;
  return (index + (back ? count - 1 : 1)) % count;
}
