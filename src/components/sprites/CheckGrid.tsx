'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ElementType, type RefObject } from 'react';
import { CHECK_AS_TYPES, type ViewLine } from '@/lib/sheetCheckView';
import { SHEET_CHECK_WORDS as W } from '@/lib/sheetCheckWords';

// The review grid (build/sheet-check-plan.md section 6): rows of cells, each
// with its loop, its frame strip with marks, its lines with a fix and "Not a
// problem", the heading count and "Show flagged only". The sheet check uses
// one column; the 8-direction set will use 8 or 4.

// 44 px tap target on touch, compact from md up, and 44 px wherever the
// pointer is a finger (the result card's rule).
const TAP = 'min-h-11 min-w-11 md:min-h-0 md:min-w-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11';
const BUTTON = `${TAP} inline-flex items-center justify-center px-2.5 py-1 rounded text-xs font-mono
  bg-bg-elevated text-text-secondary border border-border-subtle hover:bg-bg-hover cursor-pointer transition-colors`;
const TEXT_BUTTON = `${TAP} inline-flex items-center px-1 rounded text-xs font-mono text-text-secondary
  underline underline-offset-2 hover:text-text-primary cursor-pointer`;
const LINE = 'text-xs font-mono text-accent-amber min-w-0';
const MUTED = 'text-xs font-mono text-text-muted min-w-0';
const TILE_PX = 40;
const LOOP_PX = 48;
const CHECKER = {
  backgroundImage:
    'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
  backgroundSize: '6px 6px',
  backgroundPosition: '0 0, 0 3px, 3px -3px, -3px 0',
};

export interface CheckGridCell {
  id: string;
  title: string;
  subtitle?: string;
  /** The strip's frames, in order (data URLs). */
  frames: readonly string[];
  fps: number;
  /** Per strip place: the short names of its flags. */
  marks: readonly (readonly string[])[];
  /** No type: shows the unknown line and "Check as idle". */
  unknown: boolean;
  /** The unknown line, where it differs (the editor's); else Upload & Slice's. */
  unknownLine?: string;
  /** The editor's "Check as" pick for this row, which the menu keeps showing. */
  checkedAs?: string;
  lines: readonly ViewLine[];
  /** A tile at place p is frame p + offset + 1 (the editor's timeline). */
  offset?: number;
}

interface CheckGridProps {
  heading: string;
  /** Under the heading when nothing is flagged: what ran (DESIGN
   *  2026-12-27-066). The heading is described by it. */
  quiet?: string | null;
  setLines: readonly ViewLine[];
  /** One cell per row here; a set passes several per row later. */
  rows: readonly (readonly CheckGridCell[])[];
  fixLabel: (line: ViewLine) => string | null;
  onFix: (line: ViewLine) => void;
  onDismiss: (key: string) => void;
  /** A press on a flagged frame. */
  onTile: (cellId: string, place: number) => void;
  onCheckAsIdle?: (cellId: string) => void;
  /** The editor's "Check as" menu in place of "Check as idle". */
  onCheckAs?: (cellId: string, type: string) => void;
  /** The heading's element (the editor's dialog title), and a ref to it. */
  headingAs?: ElementType;
  headingRef?: RefObject<HTMLElement | null>;
}

/** The result check's mark: a 10 px red badge with a dark "!". */
function Mark() {
  return (
    <span aria-hidden="true" data-check-mark className="pointer-events-none absolute -top-1 -right-1 w-2.5 h-2.5 text-red-400">
      <svg viewBox="0 0 10 10" width="10" height="10" className="block">
        <circle cx="5" cy="5" r="5" fill="currentColor" />
        <rect x="4.25" y="1.75" width="1.5" height="4" rx="0.5" className="fill-bg-primary" />
        <rect x="4.25" y="6.75" width="1.5" height="1.5" rx="0.5" className="fill-bg-primary" />
      </svg>
    </span>
  );
}

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';
function subscribeReduced(on: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const q = window.matchMedia(REDUCE_QUERY);
  q.addEventListener?.('change', on);
  return () => q.removeEventListener?.('change', on);
}
const reducedNow = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(REDUCE_QUERY).matches;

/** The row's loop, small. Still under reduced motion, and while the tab is hidden. */
function MiniLoop({ frames, fps }: { frames: readonly string[]; fps: number }) {
  const [step, setStep] = useState(0);
  const reduced = useSyncExternalStore(subscribeReduced, reducedNow, () => false);
  useEffect(() => {
    if (reduced || frames.length < 2) return;
    const timer = setInterval(() => {
      if (!document.hidden) setStep((s) => (s + 1) % frames.length);
    }, 1000 / Math.max(1, fps));
    return () => clearInterval(timer);
  }, [reduced, frames.length, fps]);
  const src = frames.length ? frames[(reduced ? 0 : step) % frames.length] : null;
  return (
    <span aria-hidden="true" className="shrink-0 rounded border border-border-subtle overflow-hidden" style={{ width: LOOP_PX, height: LOOP_PX, ...CHECKER }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className="block w-full h-full object-contain" style={{ imageRendering: 'pixelated' }} />}
    </span>
  );
}

function Lines({ lines, fixLabel, onFix, onDismiss }: Pick<CheckGridProps, 'fixLabel' | 'onFix' | 'onDismiss'> & { lines: readonly ViewLine[] }) {
  const id = useId();
  return (
    <>
      {lines.map((line, i) => {
        const label = fixLabel(line);
        const textId = `${id}-${i}`;
        return (
          <div key={line.key} className="flex flex-wrap items-center gap-x-2 gap-y-1" data-check-line={line.flag}>
            <p id={textId} className={`${LINE} basis-full sm:basis-auto`}>{line.text}</p>
            {label && (
              <button type="button" onClick={() => onFix(line)} aria-describedby={textId} className={BUTTON} data-check-fix={line.fix ?? undefined}>
                {label}
              </button>
            )}
            <button type="button" onClick={() => onDismiss(line.key)} aria-describedby={textId} className={TEXT_BUTTON} data-check-dismiss>
              {W.notAProblem}
            </button>
          </div>
        );
      })}
    </>
  );
}

function Cell({ cell, ...p }: { cell: CheckGridCell } & Omit<CheckGridProps, 'heading' | 'setLines' | 'rows' | 'headingAs' | 'headingRef'>) {
  const unknownId = useId();
  const offset = cell.offset ?? 0;
  return (
    <div className="min-w-0 space-y-2" data-check-cell={cell.id}>
      <div className="flex items-center gap-3 min-w-0">
        <MiniLoop frames={cell.frames} fps={cell.fps} />
        <div className="min-w-0">
          <p className="text-sm font-mono text-text-primary truncate">{cell.title}</p>
          {cell.subtitle && <p className="text-[10px] font-mono text-text-muted uppercase tracking-wider">{cell.subtitle}</p>}
        </div>
      </div>
      {/* The strip scrolls sideways inside its row on a narrow screen. */}
      <div className="overflow-x-auto pt-1 -mt-1 pr-1">
        <ul className="flex gap-1 w-max" aria-label={`${cell.title}: frames`}>
          {cell.frames.map((src, place) => {
            const marks = cell.marks[place] ?? [];
            const tile = (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} alt="" className="block object-contain" style={{ width: TILE_PX, height: TILE_PX, imageRendering: 'pixelated', ...CHECKER }} />
            );
            return (
              <li key={place} className="relative">
                {marks.length ? (
                  <button
                    type="button"
                    onClick={() => p.onTile(cell.id, place)}
                    aria-label={W.tile(place + offset, marks)}
                    title={W.tile(place + offset, marks)}
                    data-flagged
                    className={`${TAP} relative inline-flex items-center justify-center p-0.5 rounded border border-red-400/60 hover:border-accent-amber cursor-pointer`}
                  >
                    {tile}
                    <Mark />
                  </button>
                ) : (
                  <span className="inline-flex p-0.5 rounded border border-border-subtle" aria-label={W.tile(place + offset, [])} role="img">
                    {tile}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {(cell.unknown || (p.onCheckAs && cell.checkedAs)) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1" {...(cell.unknown ? { 'data-check-unknown': '' } : {})}>
          {cell.unknown && <p id={unknownId} className={`${MUTED} basis-full sm:basis-auto`}>{cell.unknownLine ?? W.unknownRow}</p>}
          {p.onCheckAs ? (
            // A native menu: the phone's own picker. Each item says the whole
            // thing, "Check as walk" (HQ 2026-12-26-043). It stays once a type
            // is picked, showing it, so a wrong pick can be changed (AUDIT
            // 2026-12-26-061, step 4 L1).
            <select
              value={cell.checkedAs ?? ''}
              onChange={(e) => e.target.value && p.onCheckAs?.(cell.id, e.target.value)}
              aria-label={W.editor.checkAs}
              aria-describedby={cell.unknown ? unknownId : undefined}
              className={`${BUTTON} pr-6`}
              data-check-as
            >
              <option value="" disabled>{W.editor.checkAs}</option>
              {CHECK_AS_TYPES.map((t) => <option key={t} value={t}>{W.editor.checkAsItem(t)}</option>)}
            </select>
          ) : p.onCheckAsIdle && (
            <button type="button" onClick={() => p.onCheckAsIdle?.(cell.id)} aria-describedby={unknownId} className={BUTTON} data-check-as-idle>
              {W.checkAsIdle}
            </button>
          )}
        </div>
      )}
      <Lines lines={cell.lines} fixLabel={p.fixLabel} onFix={p.onFix} onDismiss={p.onDismiss} />
    </div>
  );
}

export default function CheckGrid({ heading, quiet, setLines, rows, headingAs: Heading = 'h3', headingRef: givenRef, ...p }: CheckGridProps) {
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const ownRef = useRef<HTMLElement>(null);
  const headingRef = givenRef ?? ownRef;
  const toggleId = useId();
  const quietId = useId();
  const shown = flaggedOnly ? rows.filter((cells) => cells.some((c) => c.lines.length > 0)) : rows;
  // "Not a problem" takes its line away: focus goes to the heading, which
  // now reads the new count.
  const dismiss = (key: string) => {
    p.onDismiss(key);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  return (
    <div className="space-y-3 min-w-0" data-check-grid>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading ref={headingRef} tabIndex={-1} aria-live="polite" aria-describedby={quiet ? quietId : undefined} className="text-sm font-mono text-text-primary focus:outline-none" data-check-heading>
          {heading}
        </Heading>
        <button
          id={toggleId}
          type="button"
          aria-pressed={flaggedOnly}
          onClick={() => setFlaggedOnly((on) => !on)}
          className={`${BUTTON} ${flaggedOnly ? 'border-accent-amber text-text-primary' : ''}`}
        >
          {W.showFlaggedOnly}
        </button>
      </div>
      {quiet && (
        <p id={quietId} className="text-[10px] font-mono text-text-muted" data-check-quiet>
          {quiet}
        </p>
      )}
      {setLines.length > 0 && (
        <div className="space-y-1" data-check-set>
          <Lines lines={setLines} fixLabel={p.fixLabel} onFix={p.onFix} onDismiss={dismiss} />
        </div>
      )}
      <ul className="space-y-3">
        {shown.map((cells) => (
          <li key={cells.map((c) => c.id).join('|')} className="rounded border border-border-default bg-bg-elevated/40 p-3 min-w-0">
            <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
              {cells.map((cell) => (
                <Cell key={cell.id} cell={cell} {...p} onDismiss={dismiss} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
