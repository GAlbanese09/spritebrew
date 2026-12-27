'use client';

// The result check on an Animate result card (design/tickets/result-check.md,
// draft 2): runs the check once per result, after the card's first paint,
// and holds what the person answered ("Not a problem") and took out, with
// the result they were for, so a new result is checked again and nothing is
// stored. The words, the places and the marks come from checkView on every
// render, so they follow the strip as it changes.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LoopSequence } from '@/lib/loopSequence';
import {
  checkView,
  putBack,
  takeOut,
  tileLabel,
  type CheckDismissed,
  type CheckFlags,
  type CheckView,
  type FlagReason,
  type TakenOut,
} from '@/lib/resultCheckCard';
import { runResultCheck, type CheckGeometry } from '@/lib/resultCheckImage';

const NOTHING: CheckView = { block: { kind: 'none' }, marks: [] };
const NONE_DISMISSED: CheckDismissed = { leftover: false };

export interface ResultCheckOptions {
  /** An Animate My Character result with a loop. */
  enabled: boolean;
  resultKey: string | null;
  /** The sheet as delivered. */
  sheetUrl: string | null;
  /** The character the animation was made from, when the store has it. */
  startUrl: string | null;
  geometry: CheckGeometry | null;
  /** The leftover background check; off on Attack and Destroy. */
  checkLeftover: boolean;
  /** The loop as it stands, and the card's own way to change it. */
  sequence: LoopSequence;
  onChange: (next: LoopSequence) => void;
}

export interface ResultCheck {
  view: CheckView;
  /** For the strip: each place's label when its tile is marked. */
  flags: ({ label: string } | null)[] | undefined;
  /** "Not a problem" on one line, or on the most-flagged line ('all'). */
  dismiss: (which: FlagReason | 'all') => void;
  takeOutNow: () => void;
  putBackNow: () => void;
}

export function useResultCheck(opts: ResultCheckOptions): ResultCheck {
  const { enabled, resultKey, sheetUrl, startUrl, geometry, checkLeftover, sequence, onChange } = opts;
  const [found, setFound] = useState<{ key: string; flags: CheckFlags } | null>(null);
  const [answered, setAnswered] = useState<{ key: string; dismissed: CheckDismissed } | null>(null);
  const [taken, setTaken] = useState<{ key: string; taken: TakenOut } | null>(null);

  const frameW = geometry?.frameW ?? 0;
  const frameH = geometry?.frameH ?? 0;
  const cols = geometry?.cols ?? 0;
  const rows = geometry?.rows ?? 0;
  const frames = geometry?.frames ?? 0;

  // Once per result, after the card's first paint (the ticket's speed rule);
  // the answer is kept with its result, so a new one shows nothing until its
  // own check is done.
  useEffect(() => {
    if (!enabled || !resultKey || !sheetUrl || frames < 1) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void runResultCheck({ sheetUrl, startUrl, geometry: { frameW, frameH, cols, rows, frames }, checkLeftover }).then((r) => {
        if (cancelled || !r) return;
        setFound({ key: resultKey, flags: { leftover: r.leftover } });
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, resultKey, sheetUrl, startUrl, frameW, frameH, cols, rows, frames, checkLeftover]);

  const flagsNow = enabled && found !== null && found.key === resultKey ? found.flags : null;
  const dismissed = answered !== null && answered.key === resultKey ? answered.dismissed : NONE_DISMISSED;
  const takenNow = taken !== null && taken.key === resultKey ? taken.taken : null;

  const view = useMemo(
    () => (flagsNow ? checkView(flagsNow, sequence, dismissed, takenNow) : NOTHING),
    [flagsNow, sequence, dismissed, takenNow]
  );
  const flags = useMemo(
    () => (flagsNow ? view.marks.map((m, pos) => (m === null ? null : { label: tileLabel(pos, m) })) : undefined),
    [flagsNow, view]
  );

  const dismiss = useCallback(
    (which: FlagReason | 'all') => {
      if (!resultKey) return;
      setAnswered((prev) => {
        const was = prev !== null && prev.key === resultKey ? prev.dismissed : NONE_DISMISSED;
        const next = which === 'all' ? { leftover: true } : { ...was, [which]: true };
        return { key: resultKey, dismissed: next };
      });
    },
    [resultKey]
  );

  const takeOutNow = useCallback(() => {
    if (!resultKey || view.block.kind !== 'lines') return;
    const t = takeOut(sequence, view.block.button.frames);
    if (t.removed.length === 0) return;
    onChange(t.after);
    setTaken({ key: resultKey, taken: t });
  }, [resultKey, view, sequence, onChange]);

  const putBackNow = useCallback(() => {
    if (!takenNow) return;
    onChange(putBack(takenNow, sequence));
    setTaken(null);
  }, [takenNow, sequence, onChange]);

  return { view, flags, dismiss, takeOutNow, putBackNow };
}
