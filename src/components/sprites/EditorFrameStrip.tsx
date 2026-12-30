'use client';

/**
 * ED-11 and ED-12, the editor's frame strip and frame timing (DESIGN's
 * ticket design/tickets/timeline.md v2, sections 2 to 4). Shown only when the
 * editor opened an animation's frames.
 *
 * - The strip: from 768 px under the canvas, above the zoom pill; on phones
 *   above the bottom bar. Thumbnails with the frame's number and duration;
 *   the active frame has the amber outline, other selected frames a teal one.
 *   Click makes a frame active; Shift adds the range; Ctrl or Cmd one frame.
 *   Drag reorders (the sheet tools' drop maths, frameDragMath); Enter on the
 *   strip plays or pauses.
 * - Its buttons at its start from 768 px; on phones in the Frames sheet,
 *   opened from the strip's own button.
 * - The preview at its end plays the stored durations; strokes show in the
 *   next pass (it reads the committed frames).
 * - FrameTimingFields: Duration (the selected frames) and Frame rate, behind
 *   the strip's "Timing" from 1024 px, and in the Frames sheet below it
 *   (DESIGN 2026-12-29-165, 2: timing sits where the frames are).
 * - "Timing" opens a small panel above the strip; Escape, a press outside or
 *   "Timing" again closes it, and the focus goes back to "Timing".
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Copy, Pause, Play, Plus, Repeat, Repeat1, SlidersHorizontal, Timer, Trash2 } from 'lucide-react';
import { useEditorStore } from './editorStore';
import { frameMarkedWords } from '@/lib/sheetCleanWords';
import {
  ADD_FRAME_LABEL,
  APPLY_TO_ALL_LABEL,
  DELETE_FRAME_LABEL,
  DUPLICATE_FRAME_LABEL,
  DURATION_HELP,
  DURATION_LABEL,
  FRAME_RATE_LABEL,
  FRAMES_SHEET_LABEL,
  TIMING_LABEL,
  LAST_FRAME_REASON,
  LOOP_LABEL,
  MIXED_LABEL,
  PAUSE_LABEL,
  PING_PONG_LABEL,
  PLAY_LABEL,
  durationText,
  frameRateFor,
  frameAtTime,
  frameLabel,
  parseDuration,
  setForLabel,
  sharedDuration,
  type PlayMode,
} from '@/lib/editorFrames';
import { FRAME_LIMIT_LINE, forgetShown, frameShown, layersFit, livePicture, type EditorLayer } from '@/lib/editorLayers';
import type { EditorFrame } from '@/lib/editorFrames';
import { insertionIndex, type Box } from '@/lib/frameDragMath';
import { nextTrapIndex, tabbableIn } from '@/lib/focusTrap';

const THUMB = 56;

/** Layers L1: a frame as shown, its visible layers laid down; while Remap
 *  colors previews it, with the layer drawn on remapped. */
const previewPictures = new WeakMap<Uint8ClampedArray, { f: EditorFrame; layers: readonly EditorLayer[]; activeLayer: number; img: Uint8ClampedArray }>();
function framePicture(f: EditorFrame, layers: readonly EditorLayer[], activeLayer: number, width: number, height: number, preview?: Uint8ClampedArray): Uint8ClampedArray {
  if (!preview) return frameShown(f, layers, width, height);
  // Kept per preview, so a playing preview lays each frame down once.
  const hit = previewPictures.get(preview);
  if (hit && hit.f === f && hit.layers === layers && hit.activeLayer === activeLayer) return hit.img;
  const img = livePicture(f, layers, width, height, activeLayer, preview);
  previewPictures.set(preview, { f, layers, activeLayer, img });
  return img;
}

/** A frame drawn at a whole zoom from 1x up to 4x within the box, or scaled
 *  down to fit when it is bigger. */
export function FrameThumb({ pixels, width, height, box = THUMB }: { pixels: Uint8ClampedArray; width: number; height: number; box?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || width <= 0 || height <= 0 || pixels.length !== width * height * 4) return;
    if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
    c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  }, [pixels, width, height]);
  const fit = Math.min(box / Math.max(1, width), box / Math.max(1, height));
  const zoom = fit >= 1 ? Math.min(4, Math.floor(fit)) : fit;
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      style={{ width: Math.max(1, Math.round(width * zoom)), height: Math.max(1, Math.round(height * zoom)), imageRendering: 'pixelated' }}
    />
  );
}

/** The loop, each frame for its stored duration; the active frame when
 *  paused. Reads the committed frames, so a stroke shows in the next pass.
 *  While Remap colors is open a frame in `previews` plays remapped (ED-16). */
export function FramePreview({ playing, mode, previews }: { playing: boolean; mode: PlayMode; previews?: ReadonlyMap<string, Uint8ClampedArray> | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = useEditorStore((s) => s.width);
  const height = useEditorStore((s) => s.height);
  useEffect(() => {
    const c = ref.current;
    if (!c || width <= 0 || height <= 0) return;
    if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let shown: Uint8ClampedArray | null = null;
    const draw = (px: Uint8ClampedArray | undefined) => {
      if (!px || px === shown || px.length !== width * height * 4) return;
      shown = px;
      ctx.putImageData(new ImageData(new Uint8ClampedArray(px), width, height), 0, 0);
    };
    const pick = (f: EditorFrame | undefined) => {
      if (!f) return undefined;
      const s = useEditorStore.getState();
      return framePicture(f, s.layers, s.activeLayer, width, height, previews?.get(f.id));
    };
    if (!playing) {
      const paint = () => { const s = useEditorStore.getState(); draw(pick(s.frames[s.activeFrame])); };
      paint();
      // Layers L1: a change of cels or of the layers repaints it too.
      const unFrame = useEditorStore.subscribe((s) => s.frames[s.activeFrame]?.cels ?? s.frames[s.activeFrame]?.pixels, paint);
      const unLayers = useEditorStore.subscribe((s) => s.layers, paint);
      return () => { unFrame(); unLayers(); };
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const s = useEditorStore.getState();
      const i = frameAtTime(s.frames.map((f) => f.durationMs), mode, now - start);
      draw(pick(s.frames[i]));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, mode, width, height, previews]);
  const fit = Math.min(THUMB / Math.max(1, width), THUMB / Math.max(1, height));
  const zoom = fit >= 1 ? Math.min(4, Math.floor(fit)) : fit;
  return (
    <div
      className="shrink-0 flex items-center justify-center rounded border border-border-default"
      style={{
        width: THUMB + 8,
        height: THUMB + 8,
        backgroundImage:
          'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
        backgroundSize: '4px 4px',
        backgroundPosition: '0 0, 0 2px, 2px -2px, -2px 0',
      }}
      role="img"
      aria-label={playing ? 'Animation preview, playing' : 'Animation preview'}
      data-frame-preview=""
    >
      <canvas
        ref={ref}
        style={{ width: Math.max(1, Math.round(width * zoom)), height: Math.max(1, Math.round(height * zoom)), imageRendering: 'pixelated' }}
      />
    </div>
  );
}

/** Duration for the selected frames ("Mixed" when they differ) and the
 *  frame rate that sets every frame. */
export function FrameTimingFields() {
  const frames = useEditorStore((s) => s.frames);
  const selected = useEditorStore((s) => s.selectedFrameIds);
  const shared = sharedDuration(frames, selected);
  const shown = shared === null || shared === 'mixed' ? '' : String(shared);
  const [text, setText] = useState(shown);
  const [shownFor, setShownFor] = useState(shown);
  const [bad, setBad] = useState(false);
  // The field follows the selection and the frames' durations while it is
  // not being typed in (set while rendering, as React suggests).
  if (shownFor !== shown) {
    setShownFor(shown);
    setText(shown);
    setBad(false);
  }
  // Frame rate follows the frames too: the rate of the duration they all
  // share, blank when they differ (AUDIT r1 M2: it started at 8 before the
  // frames loaded and stayed there).
  const fpsShown = (() => { const r = frameRateFor(frames.map((f) => f.durationMs)); return r === null ? '' : String(r); })();
  const [fps, setFps] = useState(fpsShown);
  const [fpsShownFor, setFpsShownFor] = useState(fpsShown);
  if (fpsShownFor !== fpsShown) {
    setFpsShownFor(fpsShown);
    setFps(fpsShown);
  }
  const fpsNum = Number(fps);
  const fpsOk = Number.isInteger(fpsNum) && fpsNum >= 1 && fpsNum <= 50;
  const durId = useId();
  const helpId = useId();
  const fpsId = useId();

  const commit = () => {
    if (text.trim() === shown) { setBad(false); return; }
    const ms = parseDuration(text);
    if (ms === null) { setBad(true); return; }
    setBad(false);
    useEditorStore.getState().setFrameDurations(selected, ms);
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={durId} className="text-xs font-mono text-text-muted">{DURATION_LABEL}</label>
      <div className="flex items-center gap-2">
        <input
          id={durId}
          type="text"
          inputMode="numeric"
          value={text}
          placeholder={shared === 'mixed' ? MIXED_LABEL : undefined}
          aria-invalid={bad || undefined}
          aria-describedby={helpId}
          onChange={(e) => { setText(e.target.value); setBad(false); }}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
          className="w-24 min-h-11 md:min-h-8 md:pointer-coarse:min-h-11 px-2 rounded border border-border-default bg-bg-primary text-sm font-mono text-text-primary"
        />
        <span className="text-xs font-mono text-text-muted">ms</span>
      </div>
      <p id={helpId} className={`text-xs font-mono ${bad ? 'text-accent-amber' : 'text-text-muted'}`} role={bad ? 'alert' : undefined}>
        {bad ? DURATION_HELP : selected.length > 1 ? setForLabel(selected.length) : shared === 'mixed' ? MIXED_LABEL : ' '}
      </p>
      <div className="flex items-center gap-2 flex-wrap">
        <label htmlFor={fpsId} className="text-xs font-mono text-text-muted">{FRAME_RATE_LABEL}</label>
        <input
          id={fpsId}
          type="text"
          inputMode="numeric"
          value={fps}
          placeholder={fpsShown === '' ? MIXED_LABEL : undefined}
          onChange={(e) => setFps(e.target.value)}
          className="w-14 min-h-11 md:min-h-8 md:pointer-coarse:min-h-11 px-2 rounded border border-border-default bg-bg-primary text-sm font-mono text-text-primary"
        />
        <span className="text-xs font-mono text-text-muted">fps</span>
        <button
          type="button"
          aria-disabled={!fpsOk || undefined}
          onClick={() => { if (fpsOk) useEditorStore.getState().setDurationsFromFps(fpsNum); }}
          className={`min-h-11 md:min-h-8 md:pointer-coarse:min-h-11 px-2 rounded border border-border-default text-xs font-mono ${fpsOk ? 'text-text-primary hover:bg-bg-hover cursor-pointer' : 'text-text-muted opacity-50 cursor-default'}`}
        >
          {APPLY_TO_ALL_LABEL}
        </button>
      </div>
    </div>
  );
}

interface StripProps {
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
  mode: PlayMode;
  onModeChange: (mode: PlayMode) => void;
  /** The Frames sheet opened or closed: the editor's keys wait while it is open. */
  onSheetChange: (open: boolean) => void;
  /** ED-16: while Remap colors is open, the remapped frames by id; a frame
   *  listed here shows remapped. */
  previews?: ReadonlyMap<string, Uint8ClampedArray> | null;
  /** Frames the last Clean left marked pixels in, by id, with how many: a
   *  4 px amber dot in the corner, so marks in other frames are found
   *  without paging, and the count in the tile's name (DESIGN's ticket
   *  leftover-on-open, sections 8 and 8.4.1). */
  marked?: ReadonlyMap<string, number> | null;
}

interface Drag {
  from: number;
  pointerId: number;
  x0: number;
  y0: number;
  touch: boolean;
  live: boolean;
  timer: number;
}

export default function EditorFrameStrip({ playing, onPlayingChange, mode, onModeChange, onSheetChange, previews, marked }: StripProps) {
  const frames = useEditorStore((s) => s.frames);
  const active = useEditorStore((s) => s.activeFrame);
  const selected = useEditorStore((s) => s.selectedFrameIds);
  const width = useEditorStore((s) => s.width);
  const height = useEditorStore((s) => s.height);
  const layers = useEditorStore((s) => s.layers);
  const activeLayer = useEditorStore((s) => s.activeLayer);
  // Layers L1: one shown picture per frame on screen; a frame that is gone
  // gives its picture up, and all go when the strip does (AUDIT layers-l1
  // r1 MED-4).
  useEffect(() => { forgetShown(frames.map((f) => f.id)); }, [frames]);
  useEffect(() => () => forgetShown(), []);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const tiles = useRef<(HTMLDivElement | null)[]>([]);
  const dragRef = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetButtonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const last = frames.length <= 1;
  // Layers L1: the cap counts frames times layers.
  const canGrow = layersFit(width, height, frames.length + 1, Math.max(1, layers.length));
  const st = () => useEditorStore.getState();

  const openSheet = useCallback((open: boolean) => {
    setSheetOpen(open);
    onSheetChange(open);
    if (open) requestAnimationFrame(() => sheetRef.current?.focus());
    else requestAnimationFrame(() => sheetButtonRef.current?.focus());
  }, [onSheetChange]);
  useEffect(() => () => onSheetChange(false), [onSheetChange]);

  // Once a touch drag is live the page must not pan under the finger: a
  // non-passive touchmove listener, already there when the touch starts (as
  // frameDrag.tsx's guard; iOS ignores one added mid-gesture). Without it
  // the tiles' pan-x took the first move and cancelled the drag (AUDIT r1 M1).
  useEffect(() => {
    const guard = (e: TouchEvent) => { if (dragRef.current?.live && e.cancelable) e.preventDefault(); };
    window.addEventListener('touchmove', guard, { passive: false });
    return () => window.removeEventListener('touchmove', guard);
  }, []);

  // Keep the active frame in view as it changes.
  useEffect(() => {
    tiles.current[active]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  // The Frames sheet keeps the keyboard while open: Escape closes it, Tab
  // goes round its own controls.
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const sheet = sheetRef.current;
      const target = e.target as Node | null;
      if (!sheet || !(target === document.body || (target && sheet.contains(target)))) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); openSheet(false); return; }
      if (e.key !== 'Tab') return;
      const items = tabbableIn(sheet);
      const next = nextTrapIndex(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      e.preventDefault();
      if (next >= 0) items[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sheetOpen, openSheet]);

  const pick = (i: number, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    if (e.shiftKey) st().selectFrame(i, 'range');
    else if (e.ctrlKey || e.metaKey) st().selectFrame(i, 'toggle');
    else {
      // Changing the active frame stops playback (the ticket, section 3).
      if (i !== st().activeFrame) onPlayingChange(false);
      st().selectFrame(i, 'only');
    }
  };

  // Reorder by drag: a mouse after a few pixels, touch after a short hold,
  // as the sheet tools' drags start. Escape or a cancel changes nothing.
  const boxes = (): Box[] => tiles.current.slice(0, frames.length).map((el) => {
    const r = el?.getBoundingClientRect();
    return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : { left: 0, top: 0, right: 0, bottom: 0 };
  });
  const endDrag = (commit: boolean, x?: number, y?: number) => {
    const d = dragRef.current;
    dragRef.current = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onEsc, true);
    setDropAt(null);
    if (!d) return;
    window.clearTimeout(d.timer);
    if (!d.live) return;
    // The click a drag's release may fire is not a frame click; it comes
    // straight after the release, before this timer (and none comes when the
    // release lands on another tile, so the flag must not wait for one).
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    if (!commit || x === undefined || y === undefined) return;
    const at = insertionIndex(boxes(), x, y);
    const to = at > d.from ? at - 1 : at;
    if (to !== d.from) { onPlayingChange(false); st().moveFrame(d.from, to); }
  };
  function onMove(e: PointerEvent) {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const far = Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > (d.touch ? 8 : 4);
    if (!d.live) {
      if (d.touch) { if (far) endDrag(false); return; }
      if (!far) return;
      d.live = true;
    }
    e.preventDefault();
    setDropAt(insertionIndex(boxes(), e.clientX, e.clientY));
  }
  function onUp(e: PointerEvent) { if (dragRef.current && e.pointerId === dragRef.current.pointerId) endDrag(true, e.clientX, e.clientY); }
  function onCancel() { endDrag(false); }
  function onEsc(e: KeyboardEvent) { if (e.key === 'Escape' && dragRef.current?.live) { e.preventDefault(); e.stopPropagation(); endDrag(false); } }
  const startDrag = (i: number, e: React.PointerEvent) => {
    if (e.button !== 0 || frames.length < 2) return;
    const touch = e.pointerType !== 'mouse';
    const d: Drag = { from: i, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, touch, live: false, timer: 0 };
    if (touch) d.timer = window.setTimeout(() => { if (dragRef.current === d) { d.live = true; setDropAt(i); } }, 350);
    dragRef.current = d;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onEsc, true);
  };

  // "Timing" (DESIGN 2026-12-29-165, 2), from 1024 px; below, the Frames
  // sheet holds the same fields.
  const [timingOpen, setTimingOpen] = useState(false);
  const timingButtonRef = useRef<HTMLButtonElement>(null);
  const timingPanelRef = useRef<HTMLDivElement>(null);
  const timingId = useId();
  useEffect(() => {
    if (!timingOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (timingPanelRef.current?.contains(t) || timingButtonRef.current?.contains(t)) return;
      setTimingOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setTimingOpen(false);
      timingButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [timingOpen]);

  const btn = 'shrink-0 min-h-11 min-w-11 md:min-h-8 md:min-w-8 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11 flex items-center justify-center gap-1.5 rounded-lg text-xs font-mono';
  const live = `${btn} text-text-primary hover:bg-bg-hover cursor-pointer`;
  const dim = `${btn} text-text-muted opacity-50 cursor-default`;
  const buttons = (inSheet: boolean) => (
    <>
      <button type="button" className={live} onClick={() => onPlayingChange(!playing)} aria-label={playing ? PAUSE_LABEL : PLAY_LABEL} title={playing ? PAUSE_LABEL : PLAY_LABEL}>
        {playing ? <Pause size={14} /> : <Play size={14} />}
        <span className={inSheet ? '' : 'sr-only'}>{playing ? PAUSE_LABEL : PLAY_LABEL}</span>
      </button>
      <button
        type="button"
        className={live}
        role="switch"
        aria-checked={mode === 'ping-pong'}
        aria-label={PING_PONG_LABEL}
        onClick={() => onModeChange(mode === 'loop' ? 'ping-pong' : 'loop')}
        title={mode === 'loop' ? LOOP_LABEL : PING_PONG_LABEL}
      >
        {mode === 'loop' ? <Repeat size={14} /> : <Repeat1 size={14} />}
        <span className={inSheet ? '' : 'sr-only'}>{PING_PONG_LABEL}</span>
      </button>
      {!inSheet && (
        <button
          ref={timingButtonRef}
          type="button"
          className={`${live} px-1.5 ${timingOpen ? 'bg-accent-amber/15 text-accent-amber' : ''}`}
          aria-expanded={timingOpen}
          aria-controls={timingOpen ? timingId : undefined}
          data-timing-button=""
          onClick={() => setTimingOpen((o) => !o)}
        >
          <Timer size={14} aria-hidden="true" />
          <span>{TIMING_LABEL}</span>
        </button>
      )}
      {/* At the limit the dimmed buttons' tip says why (DESIGN 2026-12-21-084,
          AUDIT layers-l1 r1 LOW-9). */}
      <button type="button" className={canGrow ? live : dim} aria-disabled={!canGrow || undefined} onClick={() => { if (canGrow) { onPlayingChange(false); st().addFrame(); } }} aria-label={ADD_FRAME_LABEL} aria-describedby={canGrow ? undefined : `${listId}-room`} title={canGrow ? ADD_FRAME_LABEL : FRAME_LIMIT_LINE}>
        <Plus size={14} />
        <span className={inSheet ? '' : 'sr-only'}>{ADD_FRAME_LABEL}</span>
      </button>
      <button type="button" className={canGrow ? live : dim} aria-disabled={!canGrow || undefined} onClick={() => { if (canGrow) { onPlayingChange(false); st().duplicateFrame(); } }} aria-label={DUPLICATE_FRAME_LABEL} aria-describedby={canGrow ? undefined : `${listId}-room`} title={canGrow ? DUPLICATE_FRAME_LABEL : FRAME_LIMIT_LINE}>
        <Copy size={14} />
        <span className={inSheet ? '' : 'sr-only'}>{DUPLICATE_FRAME_LABEL}</span>
      </button>
      <button
        type="button"
        className={last ? dim : live}
        aria-disabled={last || undefined}
        aria-describedby={last ? `${listId}-last` : undefined}
        onClick={() => { if (!last) { onPlayingChange(false); st().deleteFrame(); } }}
        aria-label={DELETE_FRAME_LABEL}
        title={last ? LAST_FRAME_REASON : DELETE_FRAME_LABEL}
      >
        <Trash2 size={14} />
        <span className={inSheet ? '' : 'sr-only'}>{DELETE_FRAME_LABEL}</span>
      </button>
    </>
  );
  const listId = useId();

  return (
    <>
      <div
        role="group"
        aria-label={FRAMES_SHEET_LABEL}
        data-frame-strip=""
        className="absolute inset-x-2 bottom-[3.75rem] md:bottom-11 md:pointer-coarse:bottom-[3.75rem] z-10 flex items-center gap-2 p-1.5 rounded-xl bg-bg-primary/95 backdrop-blur-sm border border-border-subtle"
      >
        <div className="hidden lg:flex items-center gap-0.5 shrink-0">{buttons(false)}</div>
        {timingOpen && (
          <div
            ref={timingPanelRef}
            id={timingId}
            role="group"
            aria-label={TIMING_LABEL}
            data-timing-panel=""
            className="hidden lg:flex absolute left-0 bottom-full mb-2 w-72 flex-col gap-2 rounded-xl border border-border-default bg-bg-secondary p-3 shadow-lg"
          >
            <FrameTimingFields />
          </div>
        )}
        <button
          ref={sheetButtonRef}
          type="button"
          className={`${live} lg:hidden`}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => openSheet(true)}
        >
          <SlidersHorizontal size={14} />
          <span>{FRAMES_SHEET_LABEL}</span>
        </button>
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={FRAMES_SHEET_LABEL}
          aria-multiselectable="true"
          aria-activedescendant={`${listId}-f${active}`}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); onPlayingChange(!playing); }
            // Left and Right on the list move the active frame, as a
            // listbox's arrows do (AUDIT r1 L3); Alt with them still moves
            // the frame itself (the editor's keys).
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              e.preventDefault();
              e.stopPropagation();
              const next = active + (e.key === 'ArrowLeft' ? -1 : 1);
              if (next >= 0 && next < frames.length) pick(next, { shiftKey: false, ctrlKey: false, metaKey: false });
            }
          }}
          className="flex-1 min-w-0 flex items-start gap-1.5 overflow-x-auto overscroll-x-contain rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber"
          style={{ touchAction: 'pan-x' }}
        >
          {frames.map((f, i) => {
            const isActive = i === active;
            const isSel = selected.includes(f.id);
            const ring = isActive ? 'outline outline-2 outline-accent-amber' : isSel ? 'outline outline-2 outline-teal-400' : 'outline outline-1 outline-border-subtle';
            return (
              <div
                key={f.id}
                id={`${listId}-f${i}`}
                ref={(el) => { tiles.current[i] = el; }}
                role="option"
                aria-selected={isSel}
                aria-current={isActive || undefined}
                aria-label={`${frameLabel(i + 1)}, ${durationText(f.durationMs)}${marked?.has(f.id) ? `, ${frameMarkedWords(marked.get(f.id) ?? 0)}` : ''}`}
                data-frame-index={i}
                onPointerDown={(e) => startDrag(i, e)}
                onClick={(e) => {
                  if (suppressClick.current) { suppressClick.current = false; return; }
                  pick(i, e);
                }}
                className={`relative shrink-0 flex flex-col items-center gap-0.5 p-1 rounded-md cursor-pointer select-none ${ring}`}
                style={{ touchAction: 'pan-x' }}
              >
                {dropAt === i && <span aria-hidden="true" className="absolute -left-1 top-1 bottom-1 w-0.5 rounded bg-accent-amber" />}
                {marked?.has(f.id) && <span aria-hidden="true" data-marked-dot="" className="absolute top-0.5 right-0.5 w-1 h-1 rounded-full bg-accent-amber" />}
                <div className="flex items-center justify-center" style={{ width: THUMB, height: THUMB }}>
                  <FrameThumb pixels={framePicture(f, layers, activeLayer, width, height, previews?.get(f.id))} width={width} height={height} />
                </div>
                <span className="text-xs font-mono leading-none text-text-primary tabular-nums">{i + 1}</span>
                <span className="text-xs font-mono leading-none text-text-muted tabular-nums">{durationText(f.durationMs)}</span>
                {dropAt === frames.length && i === frames.length - 1 && <span aria-hidden="true" className="absolute -right-1 top-1 bottom-1 w-0.5 rounded bg-accent-amber" />}
              </div>
            );
          })}
        </div>
        <FramePreview playing={playing} mode={mode} previews={previews} />
        {last && <span id={`${listId}-last`} hidden>{LAST_FRAME_REASON}</span>}
        {!canGrow && <span id={`${listId}-room`} hidden>{FRAME_LIMIT_LINE}</span>}
      </div>

      {/* The Frames sheet (phones): the strip's buttons and the timing. */}
      <div
        aria-hidden={!sheetOpen}
        onClick={() => openSheet(false)}
        style={{ touchAction: 'none' }}
        className={`fixed inset-0 z-[105] bg-black/50 transition-opacity duration-200 lg:hidden ${sheetOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-label={FRAMES_SHEET_LABEL}
        aria-hidden={!sheetOpen}
        inert={!sheetOpen}
        tabIndex={-1}
        className={`fixed inset-x-0 bottom-0 z-[106] lg:hidden outline-none flex flex-col gap-4 bg-bg-secondary border-t border-border-default rounded-t-2xl shadow-2xl px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] transition-transform duration-200 ease-out ${sheetOpen ? 'translate-y-0' : 'translate-y-full pointer-events-none'}`}
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-border-default" />
        <div className="flex items-center justify-between">
          <span className="text-sm font-mono font-semibold text-text-primary">{FRAMES_SHEET_LABEL}</span>
          <button type="button" onClick={() => openSheet(false)} className="min-h-11 text-xs font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer px-2 py-1">
            Done
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1">{buttons(true)}</div>
        {last && <p className="text-xs font-mono text-text-muted">{LAST_FRAME_REASON}</p>}
        <FrameTimingFields />
      </div>
    </>
  );
}
