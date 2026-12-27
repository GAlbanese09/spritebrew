'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { SpriteAnimation } from '@/lib/types';
import type { SlicerHints } from '@/lib/generationHistory';
import type { KeyName } from '@/lib/keyResidue';
import { ANIMATION_TYPES } from '@/lib/constants';
import { resolveStyleRowKey } from '@/lib/styleRowKey';
import type { CheckAnimation, RgbaImage, SheetCheckResult } from '@/lib/sheetCheck';
import { makeSheetCheckRunner, type SheetCheckRunner } from '@/lib/sheetCheckClient';
import { sheetBackground } from '@/lib/resultCheckImage';
import { useNewArtSetting } from '@/lib/snapPicture';
import {
  buildView,
  checkTypeFor,
  heightBoxShown,
  heightBoxText,
  idleFromHints,
  keepDismissed,
  oneSize,
  parseHeightLimit,
  readHeightLimit,
  rowSignature,
  settleHeightLimit,
  writeHeightLimit,
  type ViewLine,
} from '@/lib/sheetCheckView';
import { SHEET_CHECK_WORDS as W } from '@/lib/sheetCheckWords';
import CheckGrid, { type CheckGridCell } from './CheckGrid';
import { useGroupEditor } from './useGroupEditor';

// The sheet check on Upload & Slice (build/sheet-check-plan.md, approved by
// HQ 2026-12-24-059; DESIGN's words, design/sheet-check-words.md and
// 2026-12-26-020). It runs on the press, then checks again whenever a row's
// frames, its type, the project palette or the height limit change.

const TAP = 'min-h-11 md:min-h-0 pointer-coarse:min-h-11';
const PRIMARY = `${TAP} inline-flex items-center justify-center px-3 py-2 md:py-1.5 rounded text-sm font-mono
  bg-accent-amber text-bg-primary hover:bg-accent-amber/90 cursor-pointer disabled:opacity-60 disabled:cursor-wait`;

interface SheetCheckPanelProps {
  sheetId: string;
  animations: readonly SpriteAnimation[];
  frameDataUrls: Map<string, string>;
  /** The keys the page knows were the background (its leftover strip's). */
  knownBackground: ReadonlySet<KeyName>;
  /** The sheet's hints (Send to Slicer, the Gallery) and generation style. */
  hints: SlicerHints | null;
  generationStyle: string | null;
  /** Align frames with this animation in scope, or all frames for null. */
  onAlign: (scope: string | null) => void;
  /** Takes the person to Clean leftover background, or Snap to project palette. */
  onTool: (tool: 'clean' | 'snap') => void;
}

function browserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function decode(url: string): Promise<RgbaImage | null> {
  return new Promise((resolve) => {
    const el = new Image();
    el.onload = () => {
      const W0 = el.naturalWidth, H0 = el.naturalHeight;
      if (W0 < 1 || H0 < 1) return resolve(null);
      const c = document.createElement('canvas');
      c.width = W0;
      c.height = H0;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return resolve(null);
      ctx.drawImage(el, 0, 0);
      resolve({ width: W0, height: H0, data: ctx.getImageData(0, 0, W0, H0).data });
    };
    el.onerror = () => resolve(null);
    el.src = url;
  });
}

const typeLabel = (type: string) => ANIMATION_TYPES.find((t) => t.id === type)?.label ?? type;
const rowOf = (key: string) => key.slice(0, key.lastIndexOf(':'));

interface Checked {
  sheetId: string;
  result: SheetCheckResult;
  unknown: ReadonlySet<string>;
  sigs: ReadonlyMap<string, string>;
}

export default function SheetCheckPanel({ sheetId, animations, frameDataUrls, knownBackground, hints, generationStyle, onAlign, onTool }: SheetCheckPanelProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  // "Check as idle": this page only, nothing stored (DESIGN -020).
  const [asIdle, setAsIdle] = useState<ReadonlySet<string>>(() => new Set());
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [heightText, setHeightText] = useState('');
  const [heightLimit, setHeightLimit] = useState<number | null>(null);
  const palette = useNewArtSetting().palette;
  const groupEditor = useGroupEditor();
  const decodedRef = useRef(new Map<string, Promise<RgbaImage | null>>());
  const runRef = useRef(0);
  const runnerRef = useRef<SheetCheckRunner | null>(null);
  useEffect(() => () => runnerRef.current?.stop(), []);
  // The last check, for "Not a problem" until a row's frames change.
  const lastRef = useRef<Checked | null>(null);
  const heightId = useId();
  const hintId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const kept = readHeightLimit(browserStorage());
    setHeightLimit(kept);
    setHeightText(heightBoxShown(kept));
  }, []);

  // A new sheet: nothing of the last one's check is kept.
  useEffect(() => {
    decodedRef.current = new Map();
    lastRef.current = null;
    setChecked(null);
    setAsIdle(new Set());
    setDismissed(new Set());
    setOpen(false);
  }, [sheetId]);

  const rows = useMemo(() => animations.filter((a) => a.frames.length > 0), [animations]);
  const idleHinted = useMemo(
    () => idleFromHints(hints, generationStyle, generationStyle ? resolveStyleRowKey(generationStyle) : null),
    [hints, generationStyle]
  );

  const urlsOf = useCallback((a: SpriteAnimation) => a.frames.map((f) => frameDataUrls.get(f.id) ?? ''), [frameDataUrls]);

  const run = useCallback(async () => {
    const token = ++runRef.current;
    setBusy(true);
    try {
      const cache = decodedRef.current;
      const read = (url: string) => {
        let p = cache.get(url);
        if (!p) {
          p = url ? decode(url) : Promise.resolve(null);
          cache.set(url, p);
        }
        return p;
      };
      const anims: CheckAnimation[] = [];
      const sigs = new Map<string, string>();
      const unknown = new Set<string>();
      for (const a of rows) {
        const urls = urlsOf(a);
        const frames = await Promise.all(urls.map(read));
        if (token !== runRef.current) return;
        // A row with a frame that does not read says nothing.
        if (frames.some((f) => !f)) continue;
        const type = checkTypeFor(a.type, idleHinted, asIdle.has(a.id));
        if (type === null) unknown.add(a.id);
        anims.push({ id: a.id, name: a.name, type, frames: oneSize(frames as RgbaImage[]) });
        sigs.set(a.id, rowSignature(a.type, urls));
      }
      const firstFrame = anims[0]?.frames[0];
      // Off the page's thread, so a large sheet never freezes it (REV L2).
      runnerRef.current ??= makeSheetCheckRunner();
      const result = await runnerRef.current.check(anims, {
        background: firstFrame ? sheetBackground(firstFrame.data, firstFrame.width, firstFrame.height) : null,
        projectPalette: palette?.colors ?? null,
        heightLimit,
        knownKeys: [...knownBackground],
      });
      if (token !== runRef.current) return;
      // Pictures no row holds any more are let go.
      const live = new Set(rows.flatMap(urlsOf));
      for (const url of [...cache.keys()]) if (!live.has(url)) cache.delete(url);
      const last = lastRef.current;
      if (last && last.sheetId === sheetId) setDismissed((d) => keepDismissed(d, last.sigs, sigs));
      const next = { sheetId, result, unknown, sigs };
      lastRef.current = next;
      setChecked(next);
    } finally {
      if (token === runRef.current) setBusy(false);
    }
  }, [rows, urlsOf, idleHinted, asIdle, palette, heightLimit, knownBackground, sheetId]);

  // Open: check now, and again on every change it reads.
  useEffect(() => {
    if (open) void run();
  }, [open, run]);

  const press = useCallback(() => {
    if (open) void run();
    else setOpen(true);
  }, [open, run]);

  // The height box settles on leaving it or Enter, and then shows the limit
  // in use (HQ 2026-12-26-064, AUDIT -061 L3).
  const settleHeight = useCallback(() => {
    const next = settleHeightLimit(heightText, heightLimit);
    if (next !== heightLimit) {
      setHeightLimit(next);
      writeHeightLimit(browserStorage(), next);
    }
    setHeightText(heightBoxShown(next));
  }, [heightText, heightLimit]);

  const view = useMemo(() => {
    if (!checked || checked.sheetId !== sheetId) return null;
    const inRows = rows
      .filter((a) => checked.result.rows.some((r) => r.id === a.id))
      .map((a) => ({ id: a.id, name: a.name, frames: a.frames.length, unknown: checked.unknown.has(a.id) }));
    return buildView(inRows, checked.result, dismissed);
  }, [checked, sheetId, rows, dismissed]);

  const cells: CheckGridCell[][] = useMemo(() => {
    if (!view) return [];
    return view.rows.map((r) => {
      const a = rows.find((x) => x.id === r.id)!;
      return [{ id: r.id, title: r.name, subtitle: typeLabel(a.type), frames: urlsOf(a), fps: a.fps, marks: r.marks, unknown: r.unknown, lines: r.lines }];
    });
  }, [view, rows, urlsOf]);

  const fixLabel = useCallback((line: ViewLine) => (line.fix ? W.fix[line.fix] : null), []);
  const onFix = useCallback((line: ViewLine) => {
    if (line.fix === 'editor') groupEditor.open(rowOf(line.key), line.at ?? 0);
    else if (line.fix === 'align') onAlign(line.scope ?? null);
    else if (line.fix === 'clean' || line.fix === 'snap') onTool(line.fix);
  }, [groupEditor, onAlign, onTool]);
  const onDismiss = useCallback((key: string) => setDismissed((d) => new Set(d).add(key)), []);
  const onTile = useCallback((id: string, place: number) => { groupEditor.open(id, place); }, [groupEditor]);
  const onCheckAsIdle = useCallback((id: string) => setAsIdle((s) => new Set(s).add(id)), []);

  if (rows.length === 0) return null;
  return (
    <div ref={panelRef} className="space-y-4" data-sheet-check>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <button type="button" onClick={press} disabled={busy && !view} aria-busy={busy || undefined} className={PRIMARY} data-sheet-check-button>
          {W.button}
        </button>
        {open && (
          <div className="min-w-0">
            <label htmlFor={heightId} className="block text-[10px] font-mono text-text-muted mb-1 uppercase tracking-wider">
              {W.heightLabel}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id={heightId}
                type="text"
                inputMode="numeric"
                value={heightText}
                maxLength={4}
                onChange={(e) => setHeightText(heightBoxText(e.target.value))}
                onBlur={settleHeight}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    settleHeight();
                  }
                }}
                aria-invalid={heightText !== '' && parseHeightLimit(heightText) === null ? true : undefined}
                aria-describedby={hintId}
                className={`${TAP} w-20 rounded bg-bg-elevated border border-border-default px-2 py-1 text-sm font-mono text-text-primary focus:outline-none focus:border-accent-amber aria-invalid:border-red-400`}
              />
              <span className="text-xs font-mono text-text-muted">{W.heightUnit}</span>
            </div>
            <p id={hintId} className="mt-1 max-w-[16rem] text-[10px] font-mono text-text-muted">
              {W.heightHint}
            </p>
          </div>
        )}
      </div>
      {open && view && (
        <CheckGrid
          heading={view.heading}
          quiet={view.quiet}
          setLines={view.set}
          rows={cells}
          fixLabel={fixLabel}
          onFix={onFix}
          onDismiss={onDismiss}
          onTile={onTile}
          onCheckAsIdle={onCheckAsIdle}
        />
      )}
      {groupEditor.element}
    </div>
  );
}
