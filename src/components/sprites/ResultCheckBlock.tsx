'use client';

import { useEffect, useId, useRef } from 'react';
import { NOT_A_PROBLEM, PUT_BACK, type CheckBlock, type FlagReason } from '@/lib/resultCheckCard';

// 44 px tap target on touch, compact from md up, and 44 px wherever the
// pointer is a finger (the frame strip's own rule).
const TAP = 'min-h-11 min-w-11 md:min-h-0 md:min-w-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11';
// The frame strip's button style.
const BUTTON = `${TAP} inline-flex items-center justify-center px-2.5 py-1 rounded text-xs font-mono
  bg-bg-elevated text-text-secondary border border-border-subtle hover:bg-bg-hover cursor-pointer transition-colors`;
// A small text button, after its line.
const TEXT_BUTTON = `${TAP} inline-flex items-center px-1 rounded text-xs font-mono text-text-secondary
  underline underline-offset-2 hover:text-text-primary cursor-pointer`;
const LINE = 'text-xs font-mono text-accent-amber min-w-0';

interface ResultCheckBlockProps {
  block: CheckBlock;
  onDismiss: (which: FlagReason | 'all') => void;
  onTakeOut: () => void;
  onPutBack: () => void;
}

/**
 * The result check's block under the frame strip (design/tickets/
 * result-check.md, draft 2, sections 2 and 3): its lines, each with "Not a
 * problem", and one button that takes their frames out of the loop, with its
 * way back. Nothing flagged shows nothing. A polite live region, so its
 * lines are read when they appear.
 */
export default function ResultCheckBlock({ block, onDismiss, onTakeOut, onPutBack }: ResultCheckBlockProps) {
  const id = useId();
  const takeOutRef = useRef<HTMLButtonElement>(null);
  const putBackRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Where focus goes once the press has redrawn the block: Take out moves it
  // to Put them back, and Put them back moves it to the button again. "Not
  // a problem" moves it to the button left, else the next "Not a problem",
  // else the strip's first tile (AUDIT 2026-12-23-051 L1).
  const pendingFocus = useRef<'takeOut' | 'putBack' | 'afterDismiss' | null>(null);
  useEffect(() => {
    if (pendingFocus.current === 'putBack' && putBackRef.current) {
      putBackRef.current?.focus();
      pendingFocus.current = null;
    } else if (pendingFocus.current === 'takeOut' && takeOutRef.current) {
      takeOutRef.current?.focus();
      pendingFocus.current = null;
    } else if (pendingFocus.current === 'afterDismiss') {
      pendingFocus.current = null;
      if (takeOutRef.current) {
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
            <div key={line.reason} className="flex flex-wrap items-center gap-x-2" data-check-line={line.reason}>
              <p id={`${id}-${line.reason}`} className={LINE}>
                {line.text}
              </p>
              <button
                type="button"
                onClick={() => dismiss(line.reason)}
                aria-describedby={`${id}-${line.reason}`}
                className={TEXT_BUTTON}
              >
                {NOT_A_PROBLEM}
              </button>
            </div>
          ))}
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
        </>
      )}
      {block.kind === 'most' && (
        <div className="flex flex-wrap items-center gap-x-2" data-check-line="most">
          <p id={`${id}-most`} className={LINE}>
            {block.text}
          </p>
          <button type="button" onClick={() => dismiss('all')} aria-describedby={`${id}-most`} className={TEXT_BUTTON}>
            {NOT_A_PROBLEM}
          </button>
        </div>
      )}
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
