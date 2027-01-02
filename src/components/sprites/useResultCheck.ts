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
  CHANGED_WHILE_LINE,
  CLEAN_BUSY_MS,
  CLEAN_MISSED_MOST,
  askedNothingLine,
  checkView,
  cleanMissedLine,
  frameListWords,
  lookView,
  placesOf,
  putBack,
  takeOut,
  tileLabel,
  type CheckDismissed,
  type CleanedView,
  type CheckFlags,
  type CheckView,
  type FlagReason,
  type LookDismissed,
  type LookGates,
  type LookLine,
  type LookReason,
  type TakenOut,
} from '@/lib/resultCheckCard';
import type { LookFlags } from '@/lib/resultCheck';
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
  /** Pixels it changed, pixels of pink it left because they may be art, and
   *  the sheet frames it left them in (DESIGN's ticket leftover-on-open,
   *  section 8.1). */
  pixels: number;
  asked: number;
  askedFrames: number[];
  /** Those pixels by sheet frame, for "See it in the editor" (HQ 2026-12-30-093). */
  askedAt: { frame: number; idx: Int32Array }[];
}

const NOTHING: CheckView = { block: { kind: 'none' }, marks: [] };
const NONE_DISMISSED: CheckDismissed = { leftover: false };
const NO_LOOKS_DISMISSED: LookDismissed = {};
const NO_LOOKS: { lines: LookLine[]; marks: null[] } = { lines: [], marks: [] };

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
  /** Which look checks run, by the result's action (lookChecksFor). */
  looks: LookGates;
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
  /** The look checks' lines (HQ 2026-12-29-404, DESIGN -405), each with its
   *  own "Not a problem", and no fix button. */
  looks: LookLine[];
  dismissLook: (which: LookReason) => void;
  takeOutNow: () => void;
  putBackNow: () => void;
  cleanNow: () => void;
  /** A clean is running and has taken longer than a blink. */
  cleanBusy: boolean;
  undoCleanNow: () => void;
  /** A line under the block when a Clean changed nothing; else null. */
  cleanNote: string | null;
  /** That line is about pink left because it may be art: "See it in the
   *  editor" goes with it (section 8.1). */
  cleanNoteSee: boolean;
  /** What that line's clean left, by sheet frame, for the button. */
  cleanNoteAsked: { frame: number; idx: Int32Array }[] | null;
}

export function useResultCheck(opts: ResultCheckOptions): ResultCheck {
  const { enabled, resultKey, pictureUrl, deliveredUrl, rootUrl, startUrl, geometry, checkLeftover, looks, sequence, onChange, cleaned, onCleaned, carry } = opts;
  // The findings, with the result and picture they were made on: the
  // leftover check's first, the look checks' (null until ready) after.
  const [found, setFound] = useState<{ key: string; src: string; flags: CheckFlags; looks: LookFlags | null } | null>(null);
  // "Not a problem" on look lines, with the result it was for.
  const [lookAnswered, setLookAnswered] = useState<{ key: string; dismissed: LookDismissed } | null>(null);
  // A Clean that changed nothing, and its line, until the next press.
  const [missed, setMissed] = useState<{ key: string; src: string; text: string; see?: boolean; askedAt?: { frame: number; idx: Int32Array }[] } | null>(null);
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
      void runResultCheck({
        sheetUrl: pictureUrl,
        deliveredUrl,
        startUrl,
        geometry: { frameW, frameH, cols, rows, frames },
        checkLeftover,
        looks,
        // CHK-L1: the leftover lines as soon as they are known; the run
        // stops when this result or picture goes.
        onLeftover: (r) => {
          if (!cancelled) setFound({ key: resultKey, src: pictureUrl, flags: { leftover: r.leftover }, looks: null });
        },
        stopped: () => cancelled,
      }).then((r) => {
        if (cancelled || !r) return;
        setFound({ key: resultKey, src: pictureUrl, flags: { leftover: r.leftover }, looks: r.looks });
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, resultKey, pictureUrl, deliveredUrl, startUrl, frameW, frameH, cols, rows, frames, checkLeftover, looks]);

  const flagsNow = enabled && found !== null && found.key === resultKey && found.src === pictureUrl ? found.flags : null;
  const looksNow = enabled && found !== null && found.key === resultKey && found.src === pictureUrl ? found.looks : null;
  const lookDismissed = lookAnswered !== null && lookAnswered.key === resultKey ? lookAnswered.dismissed : NO_LOOKS_DISMISSED;
  const dismissed = answered !== null && answered.key === resultKey ? answered.dismissed : NONE_DISMISSED;
  const takenNow = taken !== null && taken.key === resultKey ? taken.taken : null;

  const view = useMemo(
    () => (flagsNow ? checkView(flagsNow, sequence, dismissed, takenNow, cleaned) : NOTHING),
    [flagsNow, sequence, dismissed, takenNow, cleaned]
  );
  const lookShown = useMemo(() => (looksNow ? lookView(looksNow, sequence, lookDismissed) : NO_LOOKS), [looksNow, sequence, lookDismissed]);
  // One mark a tile: the leftover check's, else a look check's.
  const flags = useMemo(
    () =>
      flagsNow
        ? sequence.order.map((_, pos) => {
            const mark = view.marks[pos] ?? lookShown.marks[pos] ?? null;
            return mark === null ? null : { label: tileLabel(pos, mark) };
          })
        : undefined,
    [flagsNow, view, lookShown, sequence]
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

  // "Not a problem" on a look line: kept with the frame the check named, so
  // the line comes back if a new check names another one.
  const dismissLook = useCallback(
    (which: LookReason) => {
      const f = looksNow?.[which];
      if (!resultKey || !f) return;
      setMissed(null);
      setLookAnswered((prev) => {
        const was = prev !== null && prev.key === resultKey ? prev.dismissed : NO_LOOKS_DISMISSED;
        return { key: resultKey, dismissed: { ...was, [which]: f.frame } };
      });
    },
    [resultKey, looksNow]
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
  // A clean that takes longer than a blink says so on its button (HQ
  // 2026-12-30-069); a result replaced or left stops it.
  const [cleanBusy, setCleanBusy] = useState(false);
  const keyNow = useRef(resultKey);
  useEffect(() => {
    keyNow.current = resultKey;
  }, [resultKey]);
  // The picture as it is now: one that changes while Clean reads stops it,
  // and the card says so (DESIGN's ticket leftover-on-open, section 8.2).
  const pictureNow = useRef(pictureUrl);
  useEffect(() => {
    pictureNow.current = pictureUrl;
  }, [pictureUrl]);
  useEffect(() => () => {
    keyNow.current = null;
  }, []);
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
    const slow = setTimeout(() => setCleanBusy(true), CLEAN_BUSY_MS);
    const stopped = () => keyNow.current !== key || pictureNow.current !== src;
    void runLeftoverClean({ sheetUrl: src, deliveredUrl, startUrl, geometry, frames: b.clean.frames, checkLeftover, stopped }).then((r) => {
      clearTimeout(slow);
      cleaning.current = false;
      setCleanBusy(false);
      // Another result: nothing to say. The same result with another
      // picture: nothing was cleaned, and the line says so (section 8.2).
      if (keyNow.current !== key) return;
      if (pictureNow.current !== src) {
        if (pictureNow.current) setMissed({ key, src: pictureNow.current, text: CHANGED_WHILE_LINE });
        return;
      }
      if (r && r.url) {
        onCleaned({ src, key, root: rootUrl, frames: [...b.clean.frames], url: r.url, words, left: r.left, heldBack: r.heldBack.length > 0, pixels: r.cleared + r.despilled + r.filled, asked: r.asked, askedFrames: r.askedFrames, askedAt: r.askedAt });
        return;
      }
      // Nothing changed: pink left because it may be art says so, with the
      // way into the editor (section 8.1); else as before.
      const askedAt = r && r.asked > 0 ? placesOf(sequence.order, r.askedFrames) : [];
      if (r && askedAt.length > 0) setMissed({ key, src, text: askedNothingLine(askedAt.map((p) => p + 1)), see: true, askedAt: r.askedAt });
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
    void runLeftoverClean({ sheetUrl: src, deliveredUrl, startUrl, geometry, frames: carry.frames, checkLeftover, stopped: () => cancelled }).then((r) => {
      if (cancelled) return;
      onCleaned(r && r.url ? { ...carry, src, url: r.url, left: r.left, heldBack: r.heldBack.length > 0, pixels: r.cleared + r.despilled + r.filled, asked: r.asked, askedFrames: r.askedFrames, askedAt: r.askedAt } : null);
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

  const noteShown = missed !== null && missed.key === resultKey && missed.src === pictureUrl && (view.block.kind === 'lines' || view.block.kind === 'most');
  const cleanNote = noteShown ? missed.text : null;
  const cleanNoteSee = noteShown && missed.see === true;
  const cleanNoteAsked = cleanNoteSee ? missed.askedAt ?? null : null;

  return { view, flags, dismiss, looks: lookShown.lines, dismissLook, takeOutNow, putBackNow, cleanNow, cleanBusy, undoCleanNow, cleanNote, cleanNoteSee, cleanNoteAsked };
}
