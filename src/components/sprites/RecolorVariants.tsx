'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useHotkeysContext } from 'react-hotkeys-hook';
import { Dialog } from '@headlessui/react';
import { X } from 'lucide-react';
import type { SavedPalette } from '@/lib/palettes';
import { applyShift, BRIGHTNESS_LABEL, BRIGHTNESS_RANGE, HUE_LABEL, HUE_RANGE, rowsOf } from '@/lib/paletteRamps';
import { PREVIEW_SNAP_LABEL } from '@/lib/projectPalette';
import {
  makeState,
  MAX_VARIANTS,
  newVariant,
  rampShare,
  readVariants,
  sheetBaseName,
  recolorPixels,
  stripSheet,
  variantFileNames,
  variantMapping,
  writeVariants,
  zipName,
  type RampShare,
  type RecolorVariant,
} from '@/lib/recolorVariants';
import { RV_WORDS as W } from '@/lib/recolorVariantsWords';
import { canvasToBlob, downloadAsZip, downloadFile } from '@/lib/downloadUtils';
import { useEditorStore } from './editorStore';
import { markBlob, markFiles } from '@/lib/aiMarkFile';
import { editorMarkNow } from './editorAiMark';
import { SUGGEST_MIN_LOOSE, SUGGEST_WORDS } from '@/lib/suggestRamps';

// Recolor variants, slice 1 (HQ 2026-12-29-006, -025, -030; DESIGN
// design/tickets/recolor-variants.md draft 2; BUILD-2
// build/recolor-variants-plan.md). "Make variants" sits under the project
// palette's ramps, in the side panel and in the Colors sheet. Variants open
// over the canvas: a dialog from 768 px, a sheet on a phone. Each variant is a
// recolored copy of the frames as they download; the sheet never changes.

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber';
const TAP = 'min-h-11 md:min-h-8 pointer-coarse:min-h-11';
const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';
const SHARE_WAIT_MS = 250;
/** The longest the count waits for the browser to be idle. */
const SHARE_IDLE_MS = 1000;
/** The editor's hotkeys scope (PixelEditorBody's EDITOR_HOTKEY_SCOPE). */
const EDITOR_SCOPE = 'editor';
const KEEP_WAIT_MS = 300;

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const q = window.matchMedia(REDUCE_QUERY);
    const on = () => setReduce(q.matches);
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduce;
}

interface Sheet {
  width: number;
  height: number;
  frames: Uint8ClampedArray[];
  durations: number[];
  name: string;
}

/** The frames as they download (every visible layer but reference layers,
 *  laid down), or the one picture. Read as shown, without the comparison
 *  with the frame as opened that Save makes (AUDIT VAR-M1). */
function readSheet(): Sheet | null {
  const st = useEditorStore.getState();
  if (!st.pixels || st.width <= 0 || st.height <= 0) return null;
  const saved = st.getFramesShown();
  const frames = saved.length > 0 ? saved.map((f) => f.pixels) : [st.getShownPixels() ?? st.pixels];
  const durations = saved.length > 0 ? saved.map((f) => (f.durationMs > 0 ? f.durationMs : 100)) : [100];
  return { width: st.width, height: st.height, frames, durations, name: st.projectName || 'sprite' };
}

// The share of the art in a ramp (AUDIT VAR-M1): counted once for every
// "Make variants" on the page (the side panel's and the Colors sheet's), only
// while one is on screen, a moment after the art or the palette last changed
// and then when the browser is idle. Never while drawing with Recolor folded.
type Art = readonly unknown[];
const sameArt = (a: Art, b: Art) => a.length === b.length && a.every((x, i) => x === b[i]);
const shareCount = {
  done: null as { palette: SavedPalette; art: Art; share: RampShare | null } | null,
  pending: null as { palette: SavedPalette; art: Art; cancel: () => void } | null,
  watchers: 0,
  version: 0,
  listeners: new Set<() => void>(),
};
function whenIdle(run: () => void): () => void {
  let idle = 0;
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  const t = setTimeout(() => {
    if (w.requestIdleCallback) idle = w.requestIdleCallback(run, { timeout: SHARE_IDLE_MS });
    else run();
  }, SHARE_WAIT_MS);
  return () => {
    clearTimeout(t);
    if (idle) w.cancelIdleCallback?.(idle);
  };
}
function requestShare(palette: SavedPalette, art: Art) {
  const d = shareCount.done;
  if (d && d.palette === palette && sameArt(d.art, art)) return;
  const p = shareCount.pending;
  if (p && p.palette === palette && sameArt(p.art, art)) return;
  p?.cancel();
  const job = { palette, art, cancel: () => {} };
  job.cancel = whenIdle(() => {
    if (shareCount.pending !== job) return;
    shareCount.pending = null;
    const sheet = readSheet();
    shareCount.done = { palette, art, share: sheet ? rampShare(sheet.frames, palette) : null };
    shareCount.version++;
    shareCount.listeners.forEach((l) => l());
  });
  shareCount.pending = job;
}
const subscribeShare = (l: () => void) => {
  shareCount.listeners.add(l);
  return () => { shareCount.listeners.delete(l); };
};
const shareVersion = () => shareCount.version;

/** Whether the element is on screen: in view, not hidden (a folded section),
 *  not slid away and not inert (the closed Colors sheet). */
function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [on, setOn] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1];
      setOn(!!e && e.isIntersecting && !el.closest('[inert]'));
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return on;
}

function useShare(palette: SavedPalette | null, onScreen: boolean): RampShare | null {
  const history = useEditorStore((s) => s.historyIndex);
  const frames = useEditorStore((s) => s.frames);
  const layers = useEditorStore((s) => s.layers);
  const pixels = useEditorStore((s) => s.pixels);
  useSyncExternalStore(subscribeShare, shareVersion, shareVersion);
  const art = useMemo<Art>(() => [history, frames, layers, pixels], [history, frames, layers, pixels]);
  useEffect(() => {
    if (!palette || !onScreen) return;
    shareCount.watchers++;
    requestShare(palette, art);
    return () => {
      shareCount.watchers--;
      if (shareCount.watchers === 0 && shareCount.pending) {
        shareCount.pending.cancel();
        shareCount.pending = null;
      }
    };
  }, [palette, onScreen, art]);
  const d = shareCount.done;
  return palette && d && d.palette === palette && sameArt(d.art, art) ? d.share : null;
}

/** "Make variants" and the line under it, by DESIGN's table. */
/** `onSuggest`: the palette has no ramps yet; "Suggest ramps" turns on "Show
 *  as ramps" and runs the suggestion (DESIGN's suggest-ramps ticket). */
export default function MakeVariants({ palette, onPreviewSnap, onSuggest }: { palette: SavedPalette | null; onPreviewSnap?: () => void; onSuggest?: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(rootRef);
  const share = useShare(palette, onScreen);
  const state = makeState(palette, share);
  const counting = !!palette && rowsOf(palette).rows.length > 0 && share === null;
  const enabled = !counting && (state === 'ready' || state === 'low');
  // No ramps yet: the suggest ticket's two lines take the hint's place.
  const few = !!palette && palette.colors.length < SUGGEST_MIN_LOOSE;
  const hint = counting ? null : state === 'no-ramps' && onSuggest ? (few ? SUGGEST_WORDS.variantsFew : SUGGEST_WORDS.variantsNone) : W.hint(state, share?.percent ?? 0);
  const [open, setOpen] = useState(false);
  const hintId = useId();
  return (
    <div ref={rootRef} data-make-variants="" data-make-state={counting ? 'counting' : state} className="flex flex-col gap-1">
      <button
        type="button"
        disabled={!enabled}
        aria-describedby={hint ? hintId : undefined}
        onClick={() => setOpen(true)}
        className={`w-full ${TAP} px-2 rounded text-xs font-mono font-bold ${FOCUS_RING} ${enabled ? 'bg-accent-amber text-bg-primary hover:brightness-110 cursor-pointer' : 'border border-border-subtle text-text-muted cursor-not-allowed'}`}
      >
        {W.button}
      </button>
      {hint && (
        <p id={hintId} data-make-hint="" className={`text-[11px] font-mono leading-snug break-words ${state === 'low' ? 'text-accent-amber' : 'text-text-muted'}`}>
          {hint}
        </p>
      )}
      {!counting && state === 'no-ramps' && onSuggest && !few && (
        <button type="button" onClick={onSuggest} data-suggest-from-variants="" className={`w-full ${TAP} px-2 rounded border border-border-subtle text-xs font-mono text-text-secondary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}>
          {SUGGEST_WORDS.button}
        </button>
      )}
      {!counting && state === 'ready' && <p data-make-limit="" className="text-[11px] font-mono leading-snug text-text-muted break-words">{W.limit}</p>}
      {!counting && (state === 'none' || state === 'low') && onPreviewSnap && (
        <button type="button" onClick={onPreviewSnap} className={`self-start ${TAP} text-[11px] font-mono text-text-secondary underline underline-offset-2 hover:text-text-primary cursor-pointer rounded ${FOCUS_RING}`}>
          {PREVIEW_SNAP_LABEL}
        </button>
      )}
      {open && palette && <VariantsPanel palette={palette} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** One tile's picture: the frame at `step`, recolored by `recolor`. */
function TileCanvas({ sheet, step, frameOf, label }: { sheet: Sheet; step: number; frameOf: (i: number) => Uint8ClampedArray; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(frameOf(step)), sheet.width, sheet.height), 0, 0);
  }, [sheet, step, frameOf]);
  return (
    <canvas
      ref={ref}
      width={sheet.width}
      height={sheet.height}
      role="img"
      aria-label={label}
      // Its own shape, never forced square: a 64 x 32 sprite draws twice as
      // wide as tall (REV-RV-L2).
      className="w-full h-auto bg-[repeating-conic-gradient(#2a2a2a_0_25%,#1f1f1f_0_50%)] bg-[length:16px_16px] rounded"
      style={{ imageRendering: 'pixelated' }}
    />
  );
}

function VariantsPanel({ palette, onClose }: { palette: SavedPalette; onClose: () => void }) {
  // The editor's keys wait while the panel is open, so Ctrl+Z behind it
  // never undoes a stroke (AUDIT VAR-L1); only this panel's own scope turn.
  const { activeScopes, enableScope, disableScope } = useHotkeysContext();
  const scopeWasOn = useRef(activeScopes.includes(EDITOR_SCOPE));
  useEffect(() => {
    const wasOn = scopeWasOn.current;
    if (wasOn) disableScope(EDITOR_SCOPE);
    return () => { if (wasOn) enableScope(EDITOR_SCOPE); };
  }, [enableScope, disableScope]);
  const sheet = useMemo(readSheet, []);
  const share = useMemo(() => (sheet ? rampShare(sheet.frames, palette) : null), [sheet, palette]);
  const [variants, setVariants] = useState<RecolorVariant[]>(() => readVariants(browserStorage(), palette.id, palette));
  const [selected, setSelected] = useState<string | null>(() => variants[0]?.id ?? null);
  const [said, setSaid] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nameId = useId();

  // Kept with the project palette, a moment after each change. A change
  // still waiting when the panel closes (Done, X or Escape within the
  // moment) is kept as it closes (REV-RV-L1).
  const firstVariants = useRef(variants);
  const pendingRef = useRef<{ palette: SavedPalette; variants: RecolorVariant[] } | null>(null);
  useEffect(() => {
    if (variants === firstVariants.current) return;
    pendingRef.current = { palette, variants };
    const t = setTimeout(() => { writeVariants(browserStorage(), palette, variants); pendingRef.current = null; }, KEEP_WAIT_MS);
    return () => clearTimeout(t);
  }, [variants, palette]);
  useEffect(() => () => {
    const p = pendingRef.current;
    if (p) writeVariants(browserStorage(), p.palette, p.variants);
  }, []);

  const mappings = useMemo(() => new Map(variants.map((v) => [v.id, variantMapping(palette, v.shifts)])), [variants, palette]);
  const files = useMemo(() => variantFileNames(sheet?.name ?? 'sprite', variants.map((v) => v.name)), [sheet, variants]);

  // Each variant's frames, recolored when a tile first shows them, until its
  // shifts change.
  const cache = useRef(new Map<string, { map: unknown; frames: (Uint8ClampedArray | undefined)[] }>());
  const frameOf = useCallback((id: string | null) => (i: number): Uint8ClampedArray => {
    if (!sheet) return new Uint8ClampedArray(4);
    const src = sheet.frames[i] ?? sheet.frames[0];
    const map = id ? mappings.get(id) : undefined;
    if (!id || !map) return src;
    let c = cache.current.get(id);
    if (!c || c.map !== map) {
      c = { map, frames: [] };
      cache.current.set(id, c);
    }
    return (c.frames[i] ??= recolorPixels(src, map));
  }, [sheet, mappings]);
  const framesFor = useMemo(() => {
    const m = new Map<string, (i: number) => Uint8ClampedArray>();
    m.set('', frameOf(null));
    for (const v of variants) m.set(v.id, frameOf(v.id));
    return m;
  }, [variants, frameOf]);

  // The tiles play together at the sheet's own timing; with reduced motion
  // they hold, and one stepper moves them all.
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reduce || !sheet || sheet.frames.length < 2) return;
    const total = sheet.durations.reduce((a, b) => a + b, 0);
    const t0 = performance.now();
    let raf = 0;
    let last = -1;
    const tick = (now: number) => {
      let t = (now - t0) % total;
      let i = 0;
      while (i < sheet.durations.length - 1 && t >= sheet.durations[i]) t -= sheet.durations[i++];
      if (i !== last) {
        last = i;
        setStep(i);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduce, sheet]);

  const add = useCallback(() => {
    if (!share) return;
    const v = newVariant(variants, palette, share);
    if (!v) return;
    setVariants([...variants, v]);
    setSelected(v.id);
  }, [variants, palette, share]);
  const update = useCallback((id: string, change: (v: RecolorVariant) => RecolorVariant) => setVariants((list) => list.map((v) => (v.id === id ? change(v) : v))), []);
  const remove = useCallback((id: string) => {
    const next = variants.filter((v) => v.id !== id);
    setVariants(next);
    setSelected(next[0]?.id ?? null);
    headingRef.current?.focus();
  }, [variants]);

  const pngOf = useCallback(async (v: RecolorVariant): Promise<Blob | null> => {
    if (!sheet) return null;
    const map = mappings.get(v.id) ?? new Map();
    const s = stripSheet(sheet.frames.map((f) => recolorPixels(f, map)), sheet.width, sheet.height);
    const c = document.createElement('canvas');
    c.width = s.width;
    c.height = s.height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(s.data), s.width, s.height), 0, 0);
    return canvasToBlob(c);
  }, [sheet, mappings]);
  const download = useCallback(async (v: RecolorVariant, file: string) => {
    const blob = await pngOf(v);
    if (!blob) return;
    // A variant is the editor's sprite in other colors: it carries the AI mark
    // when the sprite does (specs/ai-mark.md). Recoloring is not a person's edit.
    downloadFile(await markBlob(blob, editorMarkNow('sheet')), file);
    setSaid(W.downloaded(file));
  }, [pngOf]);
  const downloadAll = useCallback(async () => {
    if (!sheet || variants.length === 0) return;
    const out: { name: string; data: Blob }[] = [];
    for (let i = 0; i < variants.length; i++) {
      const blob = await pngOf(variants[i]);
      if (blob) out.push({ name: files[i], data: blob });
    }
    const zip = zipName(sheet.name);
    await downloadAsZip(await markFiles(out, editorMarkNow('sheet')), zip);
    setSaid(W.downloaded(zip));
  }, [sheet, variants, files, pngOf]);

  const sel = variants.find((v) => v.id === selected) ?? null;
  const selIndex = sel ? variants.indexOf(sel) : -1;
  const rows = rowsOf(palette).rows;
  const inArt = share ? rows.map((_, r) => r).filter((r) => share.rampPixels[r] > 0) : [];
  const nFrames = sheet?.frames.length ?? 0;

  return (
    <Dialog open onClose={onClose} initialFocus={headingRef} className="relative z-[110]">
      <div className="fixed inset-0 bg-black/60" aria-hidden="true" />
      <div className="fixed inset-0 flex items-end md:items-center justify-center md:p-4">
        <Dialog.Panel data-recolor-variants="" className="bg-bg-primary border border-border-default rounded-t-xl md:rounded-xl shadow-2xl w-full md:max-w-5xl max-h-[92vh] overflow-y-auto overflow-x-hidden p-4 md:p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title as="h2" ref={headingRef} tabIndex={-1} className="text-sm font-mono text-text-primary focus:outline-none break-words">
                {W.heading(sheet?.name ?? 'sprite')}
              </Dialog.Title>
              <p className="mt-1 text-xs font-mono text-text-muted">{W.under}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={W.done}
              className={`shrink-0 p-1 rounded text-text-muted hover:text-text-primary hover:bg-bg-hover cursor-pointer min-h-11 min-w-11 flex items-center justify-center md:min-h-8 md:min-w-8 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11 ${FOCUS_RING}`}
            >
              <X size={16} aria-hidden />
            </button>
          </div>

          {sheet && (
            <div className="flex flex-col md:flex-row gap-4 min-w-0">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:flex-1 min-w-0" data-variant-tiles="">
                <div data-variant-tile="original" className="flex flex-col gap-1 min-w-0">
                  <div className="p-1 rounded border border-border-subtle">
                    <TileCanvas sheet={sheet} step={step} frameOf={framesFor.get('')!} label={W.original} />
                  </div>
                  <p className="text-[11px] font-mono text-text-secondary truncate">{W.original}</p>
                  <p data-variant-file="original" className="hidden md:block text-[10px] font-mono text-text-muted break-words">{sheetBaseName(sheet.name)}</p>
                </div>
                {variants.map((v, i) => (
                  <div key={v.id} data-variant-tile={v.id} className="flex flex-col gap-1 min-w-0">
                    <button
                      type="button"
                      aria-pressed={v.id === selected}
                      aria-label={W.tileName(v.name || `variant-${i + 1}`)}
                      onClick={() => setSelected(v.id)}
                      className={`p-1 rounded border-2 cursor-pointer ${FOCUS_RING} ${v.id === selected ? 'border-accent-amber' : 'border-border-subtle hover:border-border-default'}`}
                    >
                      <TileCanvas sheet={sheet} step={step} frameOf={framesFor.get(v.id)!} label="" />
                    </button>
                    <p className="text-[11px] font-mono text-text-secondary truncate">{v.name || `variant-${i + 1}`}</p>
                    <p data-variant-file="" className="hidden md:block text-[10px] font-mono text-text-muted break-words">{W.layout(files[i], nFrames)}</p>
                    <button type="button" onClick={() => void download(v, files[i])} className={`hidden md:block w-full ${TAP} px-2 rounded border border-border-default text-[11px] font-mono text-text-primary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}>
                      {W.download}
                    </button>
                  </div>
                ))}
                {variants.length < MAX_VARIANTS && (
                  <button
                    type="button"
                    data-variant-add=""
                    onClick={add}
                    className={`aspect-square min-h-11 rounded border-2 border-dashed border-border-default text-xs font-mono text-text-secondary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}
                  >
                    {W.add}
                  </button>
                )}
              </div>

              {sel && (
                <div data-variant-controls="" className="md:w-72 shrink-0 flex flex-col gap-3 min-w-0">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={nameId} className="text-[10px] font-mono text-text-muted uppercase tracking-wider">{W.name}</label>
                    <input
                      id={nameId}
                      type="text"
                      value={sel.name}
                      maxLength={60}
                      onChange={(e) => update(sel.id, (v) => ({ ...v, name: e.target.value }))}
                      className={`${TAP} w-full rounded bg-bg-elevated border border-border-default px-2 py-1 text-sm font-mono text-text-primary focus:outline-none focus:border-accent-amber`}
                    />
                    <p data-variant-file="" className="md:hidden text-[10px] font-mono text-text-muted break-words">{W.layout(files[selIndex], nFrames)}</p>
                    <button type="button" onClick={() => void download(sel, files[selIndex])} className={`md:hidden self-start ${TAP} px-3 rounded border border-border-default text-[11px] font-mono text-text-primary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}>
                      {W.download}
                    </button>
                  </div>
                  {inArt.map((r) => {
                    const s = sel.shifts.find((x) => x.row === r);
                    const before = rows[r].map((i) => palette.colors[i]);
                    const after = s ? rows[r].map((i) => applyShift(palette, r, s.hue, s.brightness).colors[i]) : before;
                    const setShift = (hue: number, brightness: number) => update(sel.id, (v) => ({
                      ...v,
                      shifts: v.shifts.some((x) => x.row === r)
                        ? v.shifts.map((x) => (x.row === r ? { ...x, hue, brightness } : x))
                        : [...v.shifts, { row: r, hue, brightness, places: [...rows[r]], colors: before.map((c) => c.toLowerCase()) }],
                    }));
                    return (
                      <div key={r} data-variant-ramp={r} className="flex flex-col gap-1 border-t border-border-subtle pt-2">
                        <span className="text-[11px] font-mono text-text-secondary">{W.ramp(r + 1)}</span>
                        <div className="flex flex-wrap items-center gap-1">
                          {before.map((c, k) => <span key={`b${k}`} className="w-4 h-4 rounded-sm border border-border-subtle" style={{ background: c }} aria-hidden />)}
                          <span className="text-[10px] font-mono text-text-muted px-1">{W.to}</span>
                          {after.map((c, k) => <span key={`a${k}`} className="w-4 h-4 rounded-sm border border-border-subtle" style={{ background: c }} aria-hidden />)}
                        </div>
                        {s ? (
                          <>
                            <label className="flex flex-col gap-0.5 text-[10px] font-mono text-text-muted">
                              <span aria-hidden="true">{W.hueReadout(s.hue)}</span>
                              <input type="range" min={HUE_RANGE[0]} max={HUE_RANGE[1]} step={1} value={s.hue} aria-label={`${W.ramp(r + 1)} ${HUE_LABEL}`} aria-valuetext={W.hueReadout(s.hue)}
                                onChange={(e) => setShift(Number(e.target.value), s.brightness)} className={`w-full ${TAP} accent-[var(--accent-amber)] cursor-pointer`} />
                            </label>
                            <label className="flex flex-col gap-0.5 text-[10px] font-mono text-text-muted">
                              <span aria-hidden="true">{W.brightnessReadout(s.brightness)}</span>
                              <input type="range" min={BRIGHTNESS_RANGE[0]} max={BRIGHTNESS_RANGE[1]} step={1} value={s.brightness} aria-label={`${W.ramp(r + 1)} ${BRIGHTNESS_LABEL}`} aria-valuetext={W.brightnessReadout(s.brightness)}
                                onChange={(e) => setShift(s.hue, Number(e.target.value))} className={`w-full ${TAP} accent-[var(--accent-amber)] cursor-pointer`} />
                            </label>
                          </>
                        ) : (
                          <p className="text-[11px] font-mono text-text-muted">
                            {W.unchanged}{' '}
                            <button type="button" onClick={() => setShift(0, 0)} className={`${TAP} underline underline-offset-2 text-text-secondary hover:text-text-primary cursor-pointer rounded ${FOCUS_RING}`}>{W.shiftIt}</button>
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {share && share.loose > 0 && <p data-variant-loose="" className="text-[11px] font-mono text-text-muted">{W.loose(share.loose)}</p>}
                  <button type="button" onClick={() => remove(sel.id)} className={`self-start ${TAP} px-2 rounded border border-border-subtle text-[11px] font-mono text-text-secondary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}>
                    {W.remove}
                  </button>
                </div>
              )}
            </div>
          )}

          {reduce && sheet && sheet.frames.length > 1 && (
            <div data-variant-stepper="" className="flex items-center gap-2 text-[11px] font-mono text-text-secondary">
              <button type="button" aria-label={W.stepBack} title={W.stepBack} onClick={() => setStep((s) => (s + nFrames - 1) % nFrames)} className={`${TAP} min-w-11 px-2 rounded border border-border-subtle hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}>‹</button>
              <span aria-live="polite">{W.frameOf(step + 1, nFrames)}</span>
              <button type="button" aria-label={W.stepForward} title={W.stepForward} onClick={() => setStep((s) => (s + 1) % nFrames)} className={`${TAP} min-w-11 px-2 rounded border border-border-subtle hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}>›</button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
            <p role="status" aria-live="polite" className="mr-auto text-xs font-mono text-text-muted empty:sr-only">{said}</p>
            <button type="button" disabled={variants.length === 0} onClick={() => void downloadAll()} className={`${TAP} px-3 rounded border border-border-default text-xs font-mono text-text-primary hover:bg-bg-hover cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${FOCUS_RING}`}>
              {W.downloadAll}
            </button>
            <button type="button" onClick={onClose} className={`${TAP} px-3 rounded bg-accent-amber text-bg-primary text-xs font-mono cursor-pointer ${FOCUS_RING}`}>
              {W.done}
            </button>
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  );
}
