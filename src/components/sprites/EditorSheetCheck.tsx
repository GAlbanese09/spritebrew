'use client';

import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Dialog } from '@headlessui/react';
import { X } from 'lucide-react';
import { checkSheet, type CheckAnimation, type SheetCheckResult } from '@/lib/sheetCheck';
import { sheetBackground } from '@/lib/resultCheckImage';
import { useNewArtSetting } from '@/lib/snapPicture';
import {
  buildView,
  hashBytes,
  keepDismissed,
  parseHeightLimit,
  readHeightLimit,
  signature,
  tagType,
  writeHeightLimit,
  type ViewLine,
} from '@/lib/sheetCheckView';
import { SHEET_CHECK_WORDS as W } from '@/lib/sheetCheckWords';
import CheckGrid, { type CheckGridCell } from './CheckGrid';
import { useEditorStore } from './editorStore';

// The sheet check in the Pixel Editor (build/sheet-check-plan.md section 1;
// DESIGN 2026-12-26-034, approved by HQ 2026-12-26-043): "Check this sheet" in the
// side panel's Image group and in More tools' Image group opens the grid in a
// sheet on phones and a dialog from 768 px. A row is each tag, or one row of
// all frames with no tags. A tag named exactly a type word is typed; any other
// row is unknown until "Check as" names a type for this page.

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

interface EditorRow {
  id: string;
  name: string;
  /** The row is a tag (else the one row of all frames). */
  tag: boolean;
  /** Timeline frames, from 0. */
  from: number;
  to: number;
}

/** What the dialog checks: the frames as they were when it opened. Nothing
 *  can draw on them while it is open. */
interface Snapshot {
  rows: EditorRow[];
  frames: { width: number; height: number; data: Uint8ClampedArray }[];
  urls: string[];
  sigs: ReadonlyMap<string, string>;
  fps: number;
}

function snapshotOf(urlCache: Map<string, string>): Snapshot | null {
  const st = useEditorStore.getState();
  const frames = st.getFramesForSave();
  const { width, height } = st;
  if (frames.length === 0 || width < 1 || height < 1) return null;
  const tags = st.tags.filter((t) => t.from <= t.to && t.to < frames.length);
  const rows: EditorRow[] = tags.length
    ? tags.map((t, k) => ({ id: `tag:${k}:${t.from}-${t.to}:${t.name}`, name: t.name, tag: true, from: t.from, to: t.to }))
    : [{ id: 'all-frames', name: W.editor.allFrames, tag: false, from: 0, to: frames.length - 1 }];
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
  const sigs = new Map(rows.map((r) => [r.id, signature([r.name, ...keys.slice(r.from, r.to + 1)])]));
  const ms = frames.reduce((n, f) => n + f.durationMs, 0) / frames.length;
  return { rows, frames: frames.map((f) => ({ width, height, data: f.pixels })), urls, sigs, fps: ms > 0 ? Math.round(1000 / ms) : 8 };
}

export interface EditorSheetCheckOptions {
  /** Selects that timeline frame and brings it into view. */
  onGoToFrame: (index: number) => void;
  /** Opens Preview snap on the project palette. */
  onPreviewSnap: () => void;
}

/** The dialog, and how to open it from a button: `open(returnTo)`. */
export function useEditorSheetCheck({ onGoToFrame, onPreviewSnap }: EditorSheetCheckOptions) {
  const [isOpen, setOpen] = useState(false);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  // "Check as": this page only, nothing stored (DESIGN -034).
  const [checkAs, setCheckAs] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  // The dialog renders nothing until it opens, so the kept limit is read here.
  const [heightLimit, setHeightLimit] = useState<number | null>(() => readHeightLimit(browserStorage()));
  const [heightText, setHeightText] = useState(() => (heightLimit === null ? '' : String(heightLimit)));
  const palette = useNewArtSetting().palette;
  const lastSigs = useRef<ReadonlyMap<string, string> | null>(null);
  const urlCache = useRef(new Map<string, string>());
  const returnRef = useRef<() => HTMLElement | null>(() => null);
  const headingRef = useRef<HTMLElement | null>(null);
  const heightId = useId();
  const hintId = useId();

  // The check itself: again whenever "Check as", the palette or the limit change.
  const checked = useMemo(() => {
    if (!snap) return null;
    const unknown = new Set<string>();
    const anims: CheckAnimation[] = snap.rows.map((r) => {
      const type = (r.tag ? tagType(r.name) : null) ?? checkAs.get(r.id) ?? null;
      if (type === null) unknown.add(r.id);
      return { id: r.id, name: r.name, type, frames: snap.frames.slice(r.from, r.to + 1) };
    });
    const first = snap.frames[0];
    const result: SheetCheckResult = checkSheet(anims, {
      background: sheetBackground(first.data, first.width, first.height),
      projectPalette: palette?.colors ?? null,
      heightLimit,
      // The editor keeps no record of which key was the background, so the
      // leftover flag says nothing here (the library's rule).
      knownKeys: [],
    });
    return { result, unknown };
  }, [snap, checkAs, palette, heightLimit]);

  // The frames are read as the dialog opens, so its heading is there to take
  // the focus as the dialog's title. "Not a problem" lasts until a row's
  // frames change.
  const open = useCallback((returnTo: () => HTMLElement | null) => {
    returnRef.current = returnTo;
    const next = snapshotOf(urlCache.current);
    const before = lastSigs.current;
    if (before && next) setDismissed((d) => keepDismissed(d, before, next.sigs));
    lastSigs.current = next?.sigs ?? null;
    setSnap(next);
    setOpen(true);
  }, []);
  /** Closes it; focus goes back to the button that opened it, unless a fix
   *  takes it somewhere else. */
  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => returnRef.current()?.focus());
  }, []);

  const changeHeight = useCallback((text: string) => {
    setHeightText(text);
    const limit = parseHeightLimit(text);
    if (limit === null && text.trim() !== '') return;
    setHeightLimit(limit);
    writeHeightLimit(browserStorage(), limit);
  }, []);

  const view = useMemo(() => {
    if (!snap || !checked) return null;
    return buildView(
      snap.rows.map((r) => ({ id: r.id, name: r.name, frames: r.to - r.from + 1, unknown: checked.unknown.has(r.id), offset: r.from })),
      checked.result,
      dismissed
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
        unknownLine: r.tag ? W.editor.unknownTag : W.editor.unknownAll,
        lines: v.lines,
        offset: r.from,
      }];
    });
  }, [view, snap]);

  // Only the fixes the editor has: go to the frame, Preview snap.
  const fixLabel = useCallback((line: ViewLine) => {
    if (line.fix === 'editor') {
      const r = rowOf(line.key);
      return r ? W.editor.goToFrame(r.from + (line.at ?? 0) + 1) : null;
    }
    return line.fix === 'snap' ? W.fix.snap : null;
  }, [rowOf]);
  const onFix = useCallback((line: ViewLine) => {
    if (line.fix === 'editor') {
      const r = rowOf(line.key);
      if (!r) return;
      close(false);
      onGoToFrame(r.from + (line.at ?? 0));
    } else if (line.fix === 'snap') {
      close(false);
      onPreviewSnap();
    }
  }, [rowOf, close, onGoToFrame, onPreviewSnap]);
  const onTile = useCallback((id: string, place: number) => {
    const r = snap?.rows.find((x) => x.id === id);
    if (!r) return;
    close(false);
    onGoToFrame(r.from + place);
  }, [snap, close, onGoToFrame]);
  const onDismiss = useCallback((key: string) => setDismissed((d) => new Set(d).add(key)), []);
  // A row checked as another type checks again: its "Not a problem" answers go.
  const onCheckAs = useCallback((id: string, type: string) => {
    setCheckAs((m) => new Map(m).set(id, type));
    setDismissed((d) => new Set([...d].filter((k) => !k.startsWith(`${id}:`))));
  }, []);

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
                  value={heightText}
                  onChange={(e) => changeHeight(e.target.value)}
                  aria-describedby={hintId}
                  className={`${TAP} w-20 rounded bg-bg-elevated border border-border-default px-2 py-1 text-sm font-mono text-text-primary focus:outline-none focus:border-accent-amber`}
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
