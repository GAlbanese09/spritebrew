/**
 * The line when a sprite opens with leftover background (DESIGN's ticket
 * leftover-on-open, draft 6, sections 1 to 4; HQ 2026-12-30-086):
 * - only for the AI's own pictures (a Gallery or Generate source), and never
 *   for Attack's slash arc or Destroy's pieces, where the card's check is off;
 * - the first time a draft opens, until it is answered (cleaned, or "Not a
 *   problem"), kept in this browser by the draft's key;
 * - it speaks only for what Clean would take: marks alone never bring it.
 * Pure but for the browser storage it is handed.
 */
import { frameListWords } from './resultCheckCard';

/** The line (section 2), frames from 1. */
export function openingLineWords(frames: readonly number[]): string {
  const where = frameListWords(frames);
  return `${where.charAt(0).toUpperCase()}${where.slice(1)} may still have bits of the old background, such as pink, purple or white specks near your character.`;
}

/** The line's second button: turns on the leftover marks. */
export const SHOW_WHERE = 'Show where';

/** The tags the editor gives Attack and Destroy sheets from Gallery (the
 *  Slicer's names): the line stays off for them, as the card's check does. */
const OFF_TAGS: ReadonlySet<string> = new Set(['attack', 'destroy']);

/** Whether a sprite opened from this source, with these tags, gets the line. */
export function openingWanted(sourceKind: string | null | undefined, tagNames: readonly string[]): boolean {
  if (sourceKind !== 'gallery' && sourceKind !== 'generation') return false;
  return !tagNames.some((t) => OFF_TAGS.has(t.trim().toLowerCase()));
}

/** Where the drafts whose line was answered are kept, newest last. */
export const OPENING_STORE_KEY = 'sb.leftover-line.v1';
/** How many answered drafts are kept; the oldest go first. */
export const OPENING_KEEP = 300;

type Store = Pick<Storage, 'getItem' | 'setItem'> | null | undefined;

function readAnswered(store: Store): string[] {
  try {
    const v = JSON.parse(store?.getItem(OPENING_STORE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Whether this draft's line was answered. A draft without a key never was. */
export function openingAnswered(draftKey: string | null | undefined, store: Store): boolean {
  return !!draftKey && readAnswered(store).includes(draftKey);
}

/** Marks this draft's line answered, for good. */
export function answerOpening(draftKey: string | null | undefined, store: Store): void {
  if (!draftKey || !store) return;
  const kept = readAnswered(store).filter((k) => k !== draftKey);
  kept.push(draftKey);
  try {
    store.setItem(OPENING_STORE_KEY, JSON.stringify(kept.slice(-OPENING_KEEP)));
  } catch {
    // Kept for this visit only.
  }
}
