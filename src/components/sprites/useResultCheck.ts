'use client';

// The result check on an Animate result card (design/tickets/result-check.md,
// draft 2): runs the check on the picture the card works on, after the
// card's first paint and again whenever that picture changes (an editor
// save, a hand-on, Clean outline: REV 2026-12-27-042 H1), and holds what the
// person answered ("Not a problem") and took out, with the result they were
// for, so a new result is checked again and nothing is stored. Clean (HQ
// 2026-12-27-023) makes the cleaned picture from that same picture and hands
// it to the card, which holds it with the picture it was made from. The
// words, the places and the marks come from checkView on every render, so
// they follow the strip as it changes.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LoopSequence } from '@/lib/loopSequence';
import {
  CLEAN_MISSED_MOST,
  checkView,
  cleanMissedLine,
  frameListWords,
  placesOf,
  putBack,
  takeOut,
  tileLabel,
  type CheckDismissed,
  type CleanedView,
  type CheckFlags,
  type CheckView,
  type FlagReason,
  type TakenOut,
} from '@/lib/resultCheckCard';
import { runLeftoverClean, runResultCheck, type CheckGeometry } from '@/lib/resultCheckImage';

/** A clean, held by the card with the picture and the result it was made for. */
export interface LeftoverCleanedPicture {
  src: string;
  key: string;
  /** The picture before Clean outline when it was made: while that stays,
   *  the clean is made again for the same frames on a picture Clean outline
   *  changed (REV 2026-12-27-042 L1). */
  root: string | null;
  /** The sheet frames cleaned. */
  frames: number[];
  url: string;
  /** The places cleaned, in words, as they were at the press. */
  words: string;
  /** Sheet frames the check still marks on the cleaned picture. */
  left: number[];
  /** Whether the clean left pink close to the character's own colors alone. */
  heldBack: boolean;
}

const NOTHING: CheckView = { block: { kind: 'none' }, marks: [] };
const NONE_DISMISSED: CheckDismissed = { leftover: false };

export interface ResultCheckOptions {
  /** An Animate My Character result with a loop. */
  enabled: boolean;
  resultKey: string | null;
  /** The picture the card works on, before its palette snap: the check reads
   *  it and Clean starts from it, so what the card says is about it. */
  pictureUrl: string | null;
  /** The sheet as delivered: only pink it had at a pixel is leftover there
   *  (REV 2026-12-27-047 LO6-L1). */
  deliveredUrl: string | null;
  /** The picture before Clean outline (see LeftoverCleanedPicture.root). */
  rootUrl: string | null;
  /** The character the animation was made from, when the store has it. */
  startUrl: string | null;
  geometry: CheckGeometry | null;
  /** The leftover background check; off on Attack and Destroy. */
  checkLeftover: boolean;
  /** The loop as it stands, and the card's own way to change it. */
  sequence: LoopSequence;
  onChange: (next: LoopSequence) => void;
  /** The clean the card holds, while its picture shows; else null. */
  cleaned: CleanedView | null;
  /** Hands a new clean to the card, or null for Undo. */
  onCleaned: (c: LeftoverCleanedPicture | null) => void;
  /** A clean held for the same root but made on another picture (Clean
   *  outline changed it since): made again on this picture; else null. */
  carry: LeftoverCleanedPicture | null;
}

export interface ResultCheck {
  view: CheckView;
  /** For the strip: each place's label when its tile is marked. */
  flags: ({ label: string } | null)[] | undefined;
  /** "Not a problem" on one line, or on the most-flagged line ('all'). */
  dismiss: (which: FlagReason | 'all') => void;
  takeOutNow: () => void;
  putBackNow: () => void;
  cleanNow: () => void;
  undoCleanNow: () => void;
  /** A line under the block when a Clean changed nothing; else null. */
  cleanNote: string | null;
}

export function useResultCheck(opts: ResultCheckOptions): ResultCheck {
  const { enabled, resultKey, pictureUrl, deliveredUrl, rootUrl, startUrl, geometry, checkLeftover, sequence, onChange, cleaned, onCleaned, carry } = opts;
  const [found, setFound] = useState<{ key: string; src: string; flags: CheckFlags } | null>(null);
  // A Clean that changed nothing, and its line, until the next press.
  const [missed, setMissed] = useState<{ key: string; src: string; text: string } | null>(null);
  const [answered, setAnswered] = useState<{ key: string; dismissed: CheckDismissed } | null>(null);
  const [taken, setTaken] = useState<{ key: string; taken: TakenOut } | null>(null);

  const frameW = geometry?.frameW ?? 0;
  const frameH = geometry?.frameH ?? 0;
  const cols = geometry?.cols ?? 0;
  const rows = geometry?.rows ?? 0;
  const frames = geometry?.frames ?? 0;

  // Once per result and picture, after the card's first paint (the ticket's
  // speed rule); the answer is kept with both, so a new result or a new
  // picture shows nothing until its own check is done.
  useEffect(() => {
    if (!enabled || !resultKey || !pictureUrl || frames < 1) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void runResultCheck({ sheetUrl: pictureUrl, deliveredUrl, startUrl, geometry: { frameW, frameH, cols, rows, frames }, checkLeftover }).then((r) => {
        if (cancelled || !r) return;
        setFound({ key: resultKey, src: pictureUrl, flags: { leftover: r.leftover } });
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, resultKey, pictureUrl, deliveredUrl, startUrl, frameW, frameH, cols, rows, frames, checkLeftover]);

  const flagsNow = enabled && found !== null && found.key === resultKey && found.src === pictureUrl ? found.flags : null;
  const dismissed = answered !== null && answered.key === resultKey ? answered.dismissed : NONE_DISMISSED;
  const takenNow = taken !== null && taken.key === resultKey ? taken.taken : null;

  const view = useMemo(
    () => (flagsNow ? checkView(flagsNow, sequence, dismissed, takenNow, cleaned) : NOTHING),
    [flagsNow, sequence, dismissed, takenNow, cleaned]
  );
  const flags = useMemo(
    () => (flagsNow ? view.marks.map((m, pos) => (m === null ? null : { label: tileLabel(pos, m) })) : undefined),
    [flagsNow, view]
  );

  const dismiss = useCallback(
    (which: FlagReason | 'all') => {
      if (!resultKey) return;
      setMissed(null);
      setAnswered((prev) => {
        const was = prev !== null && prev.key === resultKey ? prev.dismissed : NONE_DISMISSED;
        const next = which === 'all' ? { leftover: true } : { ...was, [which]: true };
        return { key: resultKey, dismissed: next };
      });
    },
    [resultKey]
  );

  // Take out: the frames the first line names, or after a clean the frames
  // it did not reach.
  const takeOutNow = useCallback(() => {
    const b = view.block;
    const button = b.kind === 'lines' ? b.button : b.kind === 'cleaned' ? b.left?.button ?? null : null;
    if (!resultKey || !button) return;
    setMissed(null);
    const t = takeOut(sequence, button.frames);
    if (t.removed.length === 0) return;
    onChange(t.after);
    setTaken({ key: resultKey, taken: t });
  }, [resultKey, view, sequence, onChange]);

  const putBackNow = useCallback(() => {
    if (!takenNow) return;
    setMissed(null);
    onChange(putBack(takenNow, sequence));
    setTaken(null);
  }, [takenNow, sequence, onChange]);

  // Clean: the frames the block names, cleaned in place on the picture the
  // check read, as one change the card can undo. One press at a time; a
  // press that changes nothing says so.
  const cleaning = useRef(false);
  const cleanNow = useCallback(() => {
    const b = view.block;
    if (!resultKey || !pictureUrl || !geometry || cleaning.current || (b.kind !== 'lines' && b.kind !== 'most')) return;
    const src = pictureUrl;
    const key = resultKey;
    const nums = placesOf(sequence.order, b.clean.frames).map((p) => p + 1);
    const words = frameListWords(nums);
    const missedText = b.kind === 'most' ? CLEAN_MISSED_MOST : cleanMissedLine(nums);
    setMissed(null);
    cleaning.current = true;
    void runLeftoverClean({ sheetUrl: src, deliveredUrl, startUrl, geometry, frames: b.clean.frames, checkLeftover }).then((r) => {
      cleaning.current = false;
      if (r) onCleaned({ src, key, root: rootUrl, frames: [...b.clean.frames], url: r.url, words, left: r.left, heldBack: r.heldBack.length > 0 });
      else setMissed({ key, src, text: missedText });
    });
  }, [view, resultKey, pictureUrl, deliveredUrl, rootUrl, geometry, sequence, startUrl, checkLeftover, onCleaned]);

  // Clean outline after Clean (REV 2026-12-27-042 L1): the clean is made
  // again, for the same frames, on the picture Clean outline left; the card
  // shows the clean it holds meanwhile. Nothing left to clean drops it.
  useEffect(() => {
    if (!carry || !pictureUrl || !geometry || carry.src === pictureUrl) return;
    const src = pictureUrl;
    let cancelled = false;
    void runLeftoverClean({ sheetUrl: src, deliveredUrl, startUrl, geometry, frames: carry.frames, checkLeftover }).then((r) => {
      if (cancelled) return;
      onCleaned(r ? { ...carry, src, url: r.url, left: r.left, heldBack: r.heldBack.length > 0 } : null);
    });
    return () => {
      cancelled = true;
    };
  }, [carry, pictureUrl, deliveredUrl, startUrl, geometry, checkLeftover, onCleaned]);

  // Undo cleaning puts the frames back as delivered and brings the first line
  // and its buttons back, so a Not a problem given after the clean goes too
  // (none can come before it: the first line's Not a problem hides Clean).
  const undoCleanNow = useCallback(() => {
    setMissed(null);
    setAnswered(null);
    onCleaned(null);
  }, [onCleaned]);

  const cleanNote = missed !== null && missed.key === resultKey && missed.src === pictureUrl && (view.block.kind === 'lines' || view.block.kind === 'most') ? missed.text : null;

  return { view, flags, dismiss, takeOutNow, putBackNow, cleanNow, undoCleanNow, cleanNote };
}
