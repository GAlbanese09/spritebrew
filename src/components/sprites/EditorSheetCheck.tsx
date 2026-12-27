'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Dialog } from '@headlessui/react';
import { X } from 'lucide-react';
import type { CheckAnimation, SheetCheckOptions, SheetCheckResult } from '@/lib/sheetCheck';
import { makeSheetCheckRunner, type SheetCheckRunner } from '@/lib/sheetCheckClient';
import { sheetBackground } from '@/lib/resultCheckImage';
import { useNewArtSetting } from '@/lib/snapPicture';
import {
  buildView,
  checkAsChange,
  editorFix,
  editorFrameOf,
  editorOwnType,
  editorRows,
  editorRowSignature,
  editorTypeOf,
  editorUnknownLine,
  hashBytes,
  heightBoxShown,
  heightBoxText,
  keepDismissed,
  parseHeightLimit,
  readHeightLimit,
  settleHeightLimit,
  writeHeightLimit,
  type EditorGroup,
  type EditorRow,
  type ViewLine,
} from '@/lib/sheetCheckView';
import { SHEET_CHECK_WORDS as W } from '@/lib/sheetCheckWords';
import CheckGrid, { type CheckGridCell } from './CheckGrid';
import { useEditorStore } from './editorStore';

// The sheet check in the Pixel Editor (build/sheet-check-plan.md section 1;
// DESIGN 2026-12-26-034, approved by HQ 2026-12-26-043): "Check this sheet" in
// the side panel's Image group and in More tools' Image group opens the grid
// in a sheet on phones and a dialog from 768 px. A row is each tag, or one
// row of all frames with no tags (the group's, opened from Upload & Slice).
// A tag named exactly a type word is typed, and so is a group whose type is
// not the default Idle (HQ -064); any other row is unknown until "Check as"
// names a type for this page.

const TAP = 'min-h-11 md:min-h-0 pointer-coarse:min-h-11';

function browserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** A frame's picture for its tile and the loop. */
function toUrl(px: Uint8ClampedArray, w: number, h: number): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  return c.toDataURL('image/png');
}

/** What the dialog checks: the frames as they were when it opened. Nothing
 *  can draw on them while it is open. */
interface Snapshot {
  /** Which opening this is, so a check knows what it was for. */
  n: number;
  rows: EditorRow[];
  frames: { width: number; height: number; data: Uint8ClampedArray }[];
  urls: string[];
  sigs: ReadonlyMap<string, string>;
  fps: number;
}

let openings = 0;

function snapshotOf(urlCache: Map<string, string>, group: EditorGroup | null): Snapshot | null {
  const st = useEditorStore.getState();
  const frames = st.getFramesForSave();
  const { width, height } = st;
  if (frames.length === 0 || width < 1 || height < 1) return null;
  const rows = editorRows(st.tags, frames.length, W.editor.allFrames, group);
  const keys = frames.map((f) => `${f.id}:${hashBytes(f.pixels)}`);
  const urls = frames.map((f, i) => {
    let u = urlCache.get(keys[i]);
    if (u === undefined) {
      u = toUrl(f.pixels, width, height);
      urlCache.set(keys[i], u);
    }
    return u;
  });
  const live = new Set(keys);
  for (const k of [...urlCache.keys()]) if (!live.has(k)) urlCache.delete(k);
  const sigs = new Map(rows.map((r) => [r.id, editorRowSignature(r, keys)]));
  const ms = frames.reduce((n, f) => n + f.durationMs, 0) / frames.length;
  return { n: ++openings, rows, frames: frames.map((f) => ({ width, height, data: f.pixels })), urls, sigs, fps: ms > 0 ? Math.round(1000 / ms) : 8 };
}

/** What one check reads, and a key for it: the opening, "Check as", the
 *  palette and the limit. */
function checkInputs(snap: Snapshot, checkAs: ReadonlyMap<string, string>, colors: readonly string[] | null, heightLimit: number | null) {
  const unknown = new Set<string>();
  const anims: CheckAnimation[] = snap.rows.map((r) => {
    const type = editorTypeOf(r, checkAs);
    if (type === null) unknown.add(r.id);
    return { id: r.id, name: r.name, type, frames: snap.frames.slice(r.from, r.to + 1) };
  });
  const first = snap.frames[0];
  const opts: SheetCheckOptions = {
    background: sheetBackground(first.data, first.width, first.height),
    projectPalette: colors,
    heightLimit,
    // The editor keeps no record of which key was the background, so the
    // leftover flag says nothing here (the library's rule).
    knownKeys: [],
  };
  const key = JSON.stringify([snap.n, [...checkAs], colors, heightLimit]);
  return { anims, opts, unknown, key };
}

interface Checked {
  key: string;
  result: SheetCheckResult;
  unknown: ReadonlySet<string>;
}

export interface EditorSheetCheckOptions {
  /** Selects that timeline frame and brings it into view. */
  onGoToFrame: (index: number) => void;
  /** Opens Preview snap on the project palette. */
  onPreviewSnap: () => void;
  /** The group the editor was opened on from Upload & Slice, if any. */
  group?: EditorGroup | null;
}

/** The dialog, and how to open it from a button: `open(returnTo)`. */
export function useEditorSheetCheck({ onGoToFrame, onPreviewSnap, group = null }: EditorSheetCheckOptions) {
  const [isOpen, setOpen] = useState(false);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  // "Check as": this page only, nothing stored (DESIGN -034).
  const [checkAs, setCheckAs] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  // The dialog renders nothing until it opens, so the kept limit is read here.
  const [heightLimit, setHeightLimit] = useState<number | null>(() => readHeightLimit(browserStorage()));
  const [heightText, setHeightText] = useState(() => heightBoxShown(heightLimit));
  const palette = useNewArtSetting().palette;
  const lastSigs = useRef<ReadonlyMap<string, string> | null>(null);
  const urlCache = useRef(new Map<string, string>());
  const returnRef = useRef<() => HTMLElement | null>(() => null);
  const headingRef = useRef<HTMLElement | null>(null);
  const heightId = useId();
  const hintId = useId();

  const [checked, setChecked] = useState<Checked | null>(null);
  const runnerRef = useRef<SheetCheckRunner | null>(null);
  const runRef = useRef(0);
  useEffect(() => () => runnerRef.current?.stop(), []);
  const colors = palette?.colors ?? null;

  /** The check, off the page's thread (REV 2026-12-27-005 L2, C19). */
  const runCheck = useCallback(async (s: Snapshot, as: ReadonlyMap<string, string>): Promise<Checked | null> => {
    const token = ++runRef.current;
    const { anims, opts, unknown, key } = checkInputs(s, as, colors, heightLimit);
    runnerRef.current ??= makeSheetCheckRunner();
    const result = await runnerRef.current.check(anims, opts);
    return token === runRef.current ? { key, result, unknown } : null;
  }, [colors, heightLimit]);

  // Open: the frames as they are now, checked before the dialog shows, so
  // its heading is there to take the focus as the dialog's title. The page
  // takes presses meanwhile. "Not a problem" lasts until a row's frames
  // change.
  const open = useCallback(async (returnTo: () => HTMLElement | null) => {
    returnRef.current = returnTo;
    const next = snapshotOf(urlCache.current, group);
    const before = lastSigs.current;
    if (before && next) setDismissed((d) => keepDismissed(d, before, next.sigs));
    lastSigs.current = next?.sigs ?? null;
    const done = next ? await runCheck(next, checkAs) : null;
    if (next && !done) return;
    setSnap(next);
    setChecked(done);
    setOpen(true);
  }, [group, runCheck, checkAs]);

  // Open, and "Check as", the palette or the limit changed: check again. The
  // last answer stays on screen until the new one comes.
  useEffect(() => {
    if (!isOpen || !snap) return;
    if (checked && checked.key === checkInputs(snap, checkAs, colors, heightLimit).key) return;
    void runCheck(snap, checkAs).then((done) => {
      if (done) setChecked(done);
    });
  }, [isOpen, snap, checkAs, colors, heightLimit, checked, runCheck]);

  /** Closes it; focus goes back to the button that opened it, unless a fix
   *  takes it somewhere else. */
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => returnRef.current()?.focus());
  }, []);

  // The height box settles on leaving it or Enter, and then shows the limit
  // in use (HQ -064).
  const settleHeight = useCallback(() => {
    const next = settleHeightLimit(heightText, heightLimit);
    if (next !== heightLimit) {
      setHeightLimit(next);
      writeHeightLimit(browserStorage(), next);
    }
    setHeightText(heightBoxShown(next));
  }, [heightText, heightLimit]);

  const view = useMemo(() => {
    if (!snap || !checked) return null;
    return buildView(
      snap.rows.map((r) => ({ id: r.id, name: r.name, frames: r.to - r.from + 1, unknown: checked.unknown.has(r.id), offset: r.from })),
      checked.result,
      dismissed,
      'editor'
    );
  }, [snap, checked, dismissed]);

  const rowOf = useCallback((key: string) => snap?.rows.find((r) => r.id === key.slice(0, key.lastIndexOf(':'))) ?? null, [snap]);

  const cells: CheckGridCell[][] = useMemo(() => {
    if (!view || !snap) return [];
    return view.rows.map((v) => {
      const r = snap.rows.find((x) => x.id === v.id)!;
      return [{
        id: v.id,
        title: v.name,
        frames: snap.urls.slice(r.from, r.to + 1),
        fps: snap.fps,
        marks: v.marks,
        unknown: v.unknown,
        unknownLine: editorUnknownLine(r),
        // A row typed by its own name or group has no menu; a pick stays shown.
        checkedAs: editorOwnType(r) === null ? checkAs.get(r.id) : undefined,
        lines: v.lines,
        offset: r.from,
      }];
    });
  }, [view, snap, checkAs]);

  // Only the fixes the editor has: go to the frame, Preview snap. Each closes
  // the dialog without sending focus back to the button.
  const fixLabel = useCallback((line: ViewLine) => editorFix(line, rowOf(line.key))?.label ?? null, [rowOf]);
  const onFix = useCallback((line: ViewLine) => {
    const fix = editorFix(line, rowOf(line.key));
    if (!fix) return;
    close(false);
    if (fix.kind === 'frame') onGoToFrame(fix.index);
    else onPreviewSnap();
  }, [rowOf, close, onGoToFrame, onPreviewSnap]);
  const onTile = useCallback((id: string, place: number) => {
    const r = snap?.rows.find((x) => x.id === id);
    if (!r) return;
    close(false);
    onGoToFrame(editorFrameOf(r, place));
  }, [snap, close, onGoToFrame]);
  const onDismiss = useCallback((key: string) => setDismissed((d) => new Set(d).add(key)), []);
  const onCheckAs = useCallback((id: string, type: string) => {
    const next = checkAsChange(checkAs, dismissed, id, type);
    setCheckAs(next.checkAs);
    setDismissed(next.dismissed);
  }, [checkAs, dismissed]);

  const element = (
    <Dialog open={isOpen} onClose={() => close()} initialFocus={headingRef} className="relative z-[110]">
      <div className="fixed inset-0 bg-black/60" aria-hidden="true" />
      <div className="fixed inset-0 flex items-end md:items-center justify-center md:p-4">
        <Dialog.Panel data-editor-sheet-check="" className="bg-bg-primary border border-border-default rounded-t-xl md:rounded-xl shadow-2xl w-full md:max-w-3xl max-h-[88vh] overflow-y-auto p-4 md:p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <label htmlFor={heightId} className="block text-[10px] font-mono text-text-muted mb-1 uppercase tracking-wider">
                {W.heightLabel}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id={heightId}
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={heightText}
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
              <p id={hintId} className="mt-1 max-w-[16rem] text-[10px] font-mono text-text-muted">{W.heightHint}</p>
            </div>
            <button
              type="button"
              onClick={() => close()}
              aria-label={W.editor.close}
              className="shrink-0 p-1 rounded text-text-muted hover:text-text-primary hover:bg-bg-hover cursor-pointer min-h-11 min-w-11 flex items-center justify-center md:min-h-8 md:min-w-8 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
          {view ? (
            <CheckGrid
              heading={view.heading}
              quiet={view.quiet}
              setLines={view.set}
              rows={cells}
              fixLabel={fixLabel}
              onFix={onFix}
              onDismiss={onDismiss}
              onTile={onTile}
              onCheckAs={onCheckAs}
              headingAs={Dialog.Title}
              headingRef={headingRef}
            />
          ) : (
            <Dialog.Title className="sr-only">{W.button}</Dialog.Title>
          )}
        </Dialog.Panel>
      </div>
    </Dialog>
  );

  return { open, element };
}
