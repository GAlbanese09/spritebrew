'use client';

import { useEffect, useId, useRef } from 'react';
import { NOT_A_PROBLEM, PUT_BACK, UNDO_CLEAN, type CheckBlock, type FlagReason } from '@/lib/resultCheckCard';

// 44 px tap target on touch, compact from md up, and 44 px wherever the
// pointer is a finger (the frame strip's own rule).
const TAP = 'min-h-11 min-w-11 md:min-h-0 md:min-w-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11';
// The frame strip's button style.
const BUTTON = `${TAP} inline-flex items-center justify-center px-2.5 py-1 rounded text-xs font-mono
  bg-bg-elevated text-text-secondary border border-border-subtle hover:bg-bg-hover cursor-pointer transition-colors`;
// The main button: Clean (DESIGN 2026-12-27-024), in the card's amber.
const MAIN_BUTTON = `${TAP} inline-flex items-center justify-center px-2.5 py-1 rounded text-xs font-mono
  bg-accent-amber text-bg-primary border border-accent-amber hover:opacity-90 cursor-pointer transition-opacity`;
// A small text button, after the others.
const TEXT_BUTTON = `${TAP} inline-flex items-center px-1 rounded text-xs font-mono text-text-secondary
  underline underline-offset-2 hover:text-text-primary cursor-pointer`;
const LINE = 'text-xs font-mono text-accent-amber min-w-0';

interface ResultCheckBlockProps {
  block: CheckBlock;
  onDismiss: (which: FlagReason | 'all') => void;
  onTakeOut: () => void;
  onPutBack: () => void;
  onClean: () => void;
  onUndoClean: () => void;
  /** A line under the block when a Clean changed nothing. */
  note: string | null;
}

/**
 * The result check's block under the frame strip (design/tickets/
 * result-check.md, draft 2, sections 2 and 3; HQ 2026-12-27-023; DESIGN
 * 2026-12-27-024): its line, then one row that wraps in this order: Clean
 * leftover background (the main button), Take out, Not a problem. After a
 * clean: Undo cleaning, and for frames still marked Take out and Not a
 * problem before it, with no second Clean. Nothing flagged shows nothing. A
 * polite live region, so its lines are read when they appear.
 */
export default function ResultCheckBlock({ block, onDismiss, onTakeOut, onPutBack, onClean, onUndoClean, note }: ResultCheckBlockProps) {
  const id = useId();
  const takeOutRef = useRef<HTMLButtonElement>(null);
  const putBackRef = useRef<HTMLButtonElement>(null);
  const cleanRef = useRef<HTMLButtonElement>(null);
  const undoCleanRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Where focus goes once the press has redrawn the block: Take out moves it
  // to Put them back, and Put them back moves it to the button again. "Not
  // a problem" moves it to the button left, else the next "Not a problem",
  // else the strip's first tile (AUDIT 2026-12-23-051 L1). Clean moves it
  // to Undo once the cleaned picture shows, and Undo moves it back to Clean.
  const pendingFocus = useRef<'takeOut' | 'putBack' | 'afterDismiss' | 'undoClean' | 'clean' | null>(null);
  useEffect(() => {
    if (pendingFocus.current === 'undoClean' && undoCleanRef.current) {
      undoCleanRef.current?.focus();
      pendingFocus.current = null;
    } else if (pendingFocus.current === 'clean' && cleanRef.current) {
      cleanRef.current?.focus();
      pendingFocus.current = null;
    } else if (pendingFocus.current === 'putBack' && putBackRef.current) {
      putBackRef.current?.focus();
      pendingFocus.current = null;
    } else if (pendingFocus.current === 'takeOut' && takeOutRef.current) {
      takeOutRef.current?.focus();
      pendingFocus.current = null;
    } else if (pendingFocus.current === 'afterDismiss') {
      pendingFocus.current = null;
      if (cleanRef.current) {
        cleanRef.current.focus();
      } else if (takeOutRef.current) {
        takeOutRef.current.focus();
      } else {
        const next = rootRef.current?.querySelector<HTMLButtonElement>('button')
          ?? rootRef.current?.parentElement?.querySelector<HTMLButtonElement>('button[aria-label^="Frame "]');
        next?.focus();
      }
    }
  });
  const dismiss = (which: FlagReason | 'all') => {
    pendingFocus.current = 'afterDismiss';
    onDismiss(which);
  };

  return (
    <div ref={rootRef} aria-live="polite" data-result-check={block.kind} className={block.kind === 'none' ? undefined : 'mt-3 space-y-2'}>
      {block.kind === 'lines' && (
        <>
          {block.lines.map((line) => (
            <p key={line.reason} id={`${id}-${line.reason}`} className={LINE} data-check-line={line.reason}>
              {line.text}
            </p>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={cleanRef}
              type="button"
              onClick={() => {
                pendingFocus.current = 'undoClean';
                onClean();
              }}
              className={MAIN_BUTTON}
            >
              {block.clean.label}
            </button>
            <button
              ref={takeOutRef}
              type="button"
              onClick={() => {
                pendingFocus.current = 'putBack';
                onTakeOut();
              }}
              className={BUTTON}
            >
              {block.button.label}
            </button>
            {block.lines.map((line) => (
              <button
                key={line.reason}
                type="button"
                onClick={() => dismiss(line.reason)}
                aria-describedby={`${id}-${line.reason}`}
                className={TEXT_BUTTON}
              >
                {NOT_A_PROBLEM}
              </button>
            ))}
          </div>
        </>
      )}
      {block.kind === 'most' && (
        <>
          <p id={`${id}-most`} className={LINE} data-check-line="most">
            {block.text}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={cleanRef}
              type="button"
              onClick={() => {
                pendingFocus.current = 'undoClean';
                onClean();
              }}
              className={MAIN_BUTTON}
            >
              {block.clean.label}
            </button>
            <button type="button" onClick={() => dismiss('all')} aria-describedby={`${id}-most`} className={TEXT_BUTTON}>
              {NOT_A_PROBLEM}
            </button>
          </div>
        </>
      )}
      {block.kind === 'cleaned' && (
        <>
          <p id={`${id}-cleaned`} className={LINE} data-check-line={block.left ? 'left' : 'cleaned'}>
            {block.text}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {block.left?.button && (
              <button
                ref={takeOutRef}
                type="button"
                onClick={() => {
                  pendingFocus.current = 'putBack';
                  onTakeOut();
                }}
                className={BUTTON}
              >
                {block.left.button.label}
              </button>
            )}
            {block.left && (
              <button type="button" onClick={() => dismiss('leftover')} aria-describedby={`${id}-cleaned`} className={TEXT_BUTTON}>
                {NOT_A_PROBLEM}
              </button>
            )}
            <button
              ref={undoCleanRef}
              type="button"
              onClick={() => {
                pendingFocus.current = 'clean';
                onUndoClean();
              }}
              className={BUTTON}
            >
              {UNDO_CLEAN}
            </button>
          </div>
        </>
      )}
      {note && <p className={LINE} data-check-note>{note}</p>}
      {block.kind === 'tookOut' && (
        <>
          <p className={LINE}>{block.text}</p>
          <button
            ref={putBackRef}
            type="button"
            onClick={() => {
              pendingFocus.current = 'takeOut';
              onPutBack();
            }}
            className={BUTTON}
          >
            {PUT_BACK}
          </button>
        </>
      )}
    </div>
  );
}
