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
 *  editor's phone tool bar, its zoom controls, its frame strip, the
 *  Replace color and Remap colors sheets (AUDIT 2026-12-01-193), and Magic
 *  fix's bar. */
export const RECEIPT_OBSTACLES = `${GENERATE_BAR_SELECTOR}, aside[aria-label="Tools"], div:has(> button[aria-label="Zoom in"]), [data-frame-strip], [data-replace-sheet], [data-remap-sheet], [data-magic-bar]`;

/** The editor's canvas column and its own top bar (PixelEditorBody's grid
 *  areas), so the receipt keeps off the editor's panels and buttons. */
export const RECEIPT_EDITOR_CANVAS = 'main[class*="[grid-area:canvas]"]';
export const RECEIPT_EDITOR_HEADER = 'header[class*="[grid-area:header]"]';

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

export interface PlaceBox extends BottomBox {
  left: number;
  right: number;
}

export interface ReceiptPlace {
  /** Below 1024 px: the gaps to the left and right edges. */
  left: number;
  right: number;
  /** From 1024 px: the gap to the right edge. */
  lgRight: number;
  /** Below 1024 px: the gap to the bottom edge. */
  bottom: number;
  /** From 1024 px: the top, or null for the default under the header. */
  top: number | null;
}

/**
 * Where the receipt goes. Off the editor: 12 px from each side below
 * 1024 px, 24 px from the right from 1024 px, under the header, above
 * whatever sits along the bottom. On the editor, when its canvas column
 * shows, it keeps to that column, so it never covers the tool rail or the
 * side panel, and from 1024 px it sits below the editor's own top bar,
 * clear of Send to Animator and Save (AUDIT 2026-12-01-161 L1, L2).
 */
export function receiptPlace(
  viewport: { width: number; height: number },
  bottoms: readonly BottomBox[],
  canvas: PlaceBox | null,
  editorHeader: PlaceBox | null,
  gap = RECEIPT_GAP_PX,
): ReceiptPlace {
  const place: ReceiptPlace = { left: gap, right: gap, lgRight: gap * 2, bottom: receiptBottom(bottoms, viewport.height, gap), top: null };
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return place;
  place.left = Math.max(gap, canvas.left + gap);
  place.right = Math.max(gap, viewport.width - canvas.right + gap);
  place.lgRight = place.right;
  if (editorHeader && editorHeader.height > 0) place.top = editorHeader.bottom + gap;
  return place;
}
