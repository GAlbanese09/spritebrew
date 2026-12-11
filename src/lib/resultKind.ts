/**
 * The result card's kind and what it offers (G3, DESIGN,
 * design/generate-pass/g3-ticket.md 1.1 to 1.6; generate-pass.md 5.2), as
 * HQ ruled it for this round (room 2026-12-08-035, -041, -050): no "Animate
 * another action" and no first-time line until the AnimateForm part ships
 * after Jan 9. Pure, so it is tested offline (scripts/result-card-test.mjs);
 * GenerationResult.tsx draws what it returns.
 *
 * The kind comes from the shown result's style id and job mode, which the
 * page keeps beside the card when a job finishes (the store's resultStyle and
 * resultMode), and, for an Animate My Character result, whether the card can
 * play the sheet as a loop.
 */

import { getStyleById } from './styleRegistry';
import { cardsApply } from './createCards';
import type { CreateFacing } from '@/stores/spriteStore';

export type ResultMode = 'create' | 'animate';

/**
 * - A: a still from a character style (not Sprite Collection).
 * - B: a still from any other style, Sprite Collection included.
 * - C: a text animation (a create job with an animation style).
 * - D: an Animate My Character result the card plays as a loop.
 * - E: an Animate My Character result without a loop.
 * - F: a card no job made (an editor save, the Gallery's Send to Slicer):
 *   today's card as it is.
 */
export type ResultKind = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export function resultKind(style: string | null, mode: ResultMode | null, hasLoop: boolean): ResultKind {
  if (style === null || mode === null) return 'F';
  if (mode === 'animate') return hasLoop ? 'D' : 'E';
  const found = getStyleById(style);
  if (found?.isAnimation) return 'C';
  if (found && cardsApply(found)) return 'A';
  return 'B';
}

/** The card's buttons, by what they do. "Edit" and "Edit frames" are today's
 *  Send to Editor; "Animate this" is today's Send to Animator with the
 *  facing written first. */
export type CardAction =
  | 'animate'
  | 'edit'
  | 'edit-frames'
  | 'download-png'
  | 'download-gif'
  | 'download-for'
  | 'slicer'
  | 'delivered'
  | 'gallery'
  | 'another';

export const ACTION_LABELS: Record<CardAction, string> = {
  animate: 'Animate this',
  edit: 'Edit',
  'edit-frames': 'Edit frames',
  'download-png': 'Download PNG',
  'download-gif': 'Download GIF',
  slicer: 'Send to Slicer',
  delivered: 'Download as delivered',
  gallery: 'View Gallery',
  another: 'Generate Another',
  // The engine downloads' menu (DESIGN 2026-12-10-035; src/lib/loopExport.ts).
  'download-for': 'Download for',
};

const NEXT_ROWS: Record<ResultKind, readonly CardAction[]> = {
  A: ['animate', 'edit', 'download-png'],
  B: ['download-png', 'edit', 'animate'],
  C: ['download-png', 'slicer', 'edit-frames'],
  D: ['download-gif', 'download-for', 'edit-frames'],
  E: ['download-png', 'edit-frames'],
  F: [],
};

const LOWER_ROWS: Record<ResultKind, readonly CardAction[]> = {
  A: ['slicer', 'gallery', 'another'],
  B: ['slicer', 'gallery', 'another'],
  C: ['gallery', 'another'],
  D: ['slicer', 'download-png', 'delivered', 'gallery', 'another'],
  E: ['slicer', 'gallery', 'another'],
  F: [],
};

/** The row headed "Next", primary first. F has none. */
export function nextRow(kind: ResultKind): readonly CardAction[] {
  return NEXT_ROWS[kind];
}

/** The buttons at the foot of the card, in order. F keeps today's. */
export function lowerRow(kind: ResultKind): readonly CardAction[] {
  return LOWER_ROWS[kind];
}

/** "Face the other way, free": on stills only (A, B). */
export function canMirror(kind: ResultKind): boolean {
  return kind === 'A' || kind === 'B';
}

/** A sprite asked to face left (made facing right) opens mirrored, with the
 *  teal line (g3-ticket.md 1.4). No card asks for left today. */
export function opensMirrored(kind: ResultKind, facing: CreateFacing): boolean {
  return canMirror(kind) && facing === 'left';
}

export const NEXT_HEADING = 'Next';
export const MIRROR_LABEL = 'Face the other way, free';
export const MIRROR_UNDO_LABEL = 'Show as made';
export const MIRRORED_LEFT_LINE = 'Mirrored to face left, free. Your Gallery keeps it as made.';

/** Under 1024 px the card is the first block after a result, until the form
 *  shows again (Show form to generate another, Generate Another, a tab
 *  press) or while Auto-Prep waits in step 1 (g3-ticket.md 1.6). */
export function resultCardFirst(state: { narrow: boolean; hasResult: boolean; showForm: boolean; prepPending: boolean }): boolean {
  return state.narrow && state.hasResult && !state.showForm && !state.prepPending;
}

/** The page's three blocks in the order they are drawn: the tabs first,
 *  then the form and the card, or the card and the form when the card comes
 *  first. Each is the same keyed element in either order, so the card keeps
 *  its state (zoom, Sheet or Playing, background removal, the mirror). */
export function inPhoneOrder<T>(cardFirst: boolean, [tabs, form, card]: readonly [T, T, T]): T[] {
  return cardFirst ? [tabs, card, form] : [tabs, form, card];
}
