/**
 * A loop the Animate result card sends to the Slicer (HQ 2026-12-10-031;
 * src/lib/loopExport.ts), and how the store, the card and the Slicer tell it
 * apart from the card's own picture and hints. Its own module, with no
 * imports but a type, because the store reads it (AUDIT engine-downloads-1
 * r1 H1): the writers stay out of every page's bundle.
 *
 * The card and the Slicer share the store's sheet hints. A loop sent to the
 * Slicer has its own hints (fewer frames, its speed), so the store keeps the
 * card's beside them and the card reads its own while the Slicer works on
 * the loop. The loop lasts only while the card's picture is the one it was
 * cut from (spriteStore.ts, loopAfter).
 */

import type { SlicerHints } from '@/lib/generationHistory';

/** A loop sent from the card to the Slicer. */
export interface SlicerLoop {
  /** The card picture it was cut from (the working image when sent). */
  from: string;
  /** The loop as a sheet, in the card sheet's columns. */
  image: string;
  /** The Slicer's hints for it. */
  hints: SlicerHints;
  /** The card's own hints, which the card reads while the Slicer has the loop. */
  cardHints: SlicerHints;
}

/** Whether two hints say the same, key by key (a saved slicer session holds a
 *  copy, not the store's object). */
export function sameHints(a: SlicerHints, b: SlicerHints): boolean {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return false;
  return ka.every((k) => (a as unknown as Record<string, unknown>)[k] === (b as unknown as Record<string, unknown>)[k]);
}

/** The hints to put back when a loop is forgotten: the card's, where the
 *  store still holds the loop's (or a saved slicer session's copy of them);
 *  anything else the store holds meanwhile stays. */
export function hintsWithoutLoop(current: SlicerHints | null, loop: SlicerLoop): SlicerHints | null {
  return current && sameHints(current, loop.hints) ? loop.cardHints : current;
}

/** The hints the card reads: its own while the Slicer has a loop sent from
 *  the picture it shows (the store holding the loop's hints, or a copy of
 *  them from a saved slicer session); the store's otherwise. */
export function cardHintsOf(current: SlicerHints | null, loop: SlicerLoop | null, shown: string | null): SlicerHints | null {
  if (current && loop && shown !== null && shown === loop.from && sameHints(current, loop.hints)) return loop.cardHints;
  return current;
}

/** The picture the Slicer loads: the loop, for the card picture it came
 *  from; that picture itself for any other. */
export function slicerImageOf(loop: SlicerLoop | null, generated: string | null): string | null {
  if (generated === null) return null;
  return loop && loop.from === generated ? loop.image : generated;
}

/** What the card handed the Slicer: the picture it loads and the loop's
 *  speed. The Slicer keeps the sheet it made only for the same hand-over, so
 *  the same picture sent again at another speed is sliced again (AUDIT
 *  engine-downloads-1 r1 L5). */
export interface HandOver {
  image: string;
  fps?: number;
}
export function handOverOf(loop: SlicerLoop | null, generated: string | null): HandOver | null {
  const image = slicerImageOf(loop, generated);
  if (image === null) return null;
  return loop && loop.from === generated && loop.hints.fps !== undefined ? { image, fps: loop.hints.fps } : { image };
}
export function sameHandOver(a: HandOver | null, b: HandOver | null): boolean {
  return a !== null && b !== null && a.image === b.image && a.fps === b.fps;
}
