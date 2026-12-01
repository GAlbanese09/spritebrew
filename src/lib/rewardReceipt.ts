// The daily reward receipt's words (SB-10; DESIGN
// design/tickets/reward-receipt-and-sample.md). Every number comes from the
// reward, the balance and the constants.

import { STREAK_INTERVAL_DAYS } from '@/lib/constants';
import { GENERATE_BAR_SELECTOR } from '@/lib/generateBarHeight';
import type { PendingReward } from '@/stores/spriteStore';

/** How long a reward shows, the dialog and the receipt alike. */
export const AUTO_DISMISS_MS = 5000;

const DOT = '·';

/** The daily login and the streak bonus are receipts; the one-time rewards
 *  keep the dialog. */
export function isReceiptReward(r: Pick<PendingReward, 'type'>): boolean {
  return r.type === 'daily_login' || r.type === 'streak_bonus';
}

/** The next streak day that doubles the reward. */
export function nextDoubleDay(day: number, interval = STREAK_INTERVAL_DAYS): number {
  return (Math.floor(day / interval) + 1) * interval;
}

function tokens(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'token' : 'tokens'}`;
}

export interface ReceiptWords {
  /** Line 1's bold part. */
  bold: string;
  /** The rest of line 1, after the bold part. */
  rest: string;
  line2: string;
  /** What a screen reader says, once. */
  spoken: string;
}

export function receiptWords(
  r: Extract<PendingReward, { type: 'daily_login' | 'streak_bonus' }> | Omit<Extract<PendingReward, { type: 'daily_login' | 'streak_bonus' }>, 'id'>,
  balance: number,
  interval = STREAK_INTERVAL_DAYS,
): ReceiptWords {
  const bold = `${tokens(r.amount)} added`;
  const after = r.type === 'daily_login' ? `day ${r.streakDay} of your streak` : `${r.streakDay}-day streak bonus`;
  const balanceLine = `Balance ${tokens(balance)}.`;
  let line2 = balanceLine;
  if (r.type === 'daily_login') {
    const next = nextDoubleDay(r.streakDay, interval);
    line2 += next === r.streakDay + 1 ? ' Tomorrow doubles it.' : ` Day ${next} doubles it.`;
  }
  return { bold, rest: ` ${DOT} ${after}`, line2, spoken: `${bold}, ${after}. ${balanceLine}` };
}

/** The gap between the receipt and what it keeps clear of, or the edge. */
export const RECEIPT_GAP_PX = 12;

/** How near the bottom edge a box must end to count as sitting along it. */
const BOTTOM_REACH_PX = 160;

/** What can sit along the bottom edge below 1024 px: the Generate bar, the
 *  editor's phone tool bar, its zoom controls and its frame strip. */
export const RECEIPT_OBSTACLES = `${GENERATE_BAR_SELECTOR}, aside[aria-label="Tools"], div:has(> button[aria-label="Zoom in"]), [data-frame-strip]`;

export interface BottomBox {
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * How far above the bottom edge the receipt sits below 1024 px: the gap
 * above the highest box that sits along the bottom edge, or the gap alone.
 * A box counts when it shows, starts in the lower half and ends near the
 * edge, so a full-height side panel or a control higher up is left alone.
 */
export function receiptBottom(boxes: readonly BottomBox[], viewportHeight: number, gap = RECEIPT_GAP_PX): number {
  let room = 0;
  for (const b of boxes) {
    if (b.width <= 0 || b.height <= 0) continue;
    if (b.top < viewportHeight / 2) continue;
    if (viewportHeight - b.bottom > BOTTOM_REACH_PX) continue;
    room = Math.max(room, viewportHeight - b.top);
  }
  return room + gap;
}
