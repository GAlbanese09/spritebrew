'use client';

/**
 * ED-16, Remap colors (DESIGN's ticket design/tickets/remap-colors.md): the
 * panel that takes the Tool group's place (a sheet on a phone) until Apply
 * or Cancel. Every color in scope is listed, most used first, each with a
 * target and a lock; "Match to" fills the targets from a saved palette (each
 * color's nearest in OKLab); the canvas and the strip show the result live;
 * "Show original" shows the frames as they are. Apply is one undo step.
 * "Apply to a copy" makes a new animation on Upload & Slice and leaves the
 * editor's frames as they are; it is offered only when the editor was
 * opened from an animation.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Lock, LockOpen } from 'lucide-react';
import { copyRefusal, REMAP_OTHER_LAYER_LINE, REMAP_REFERENCE_ONLY_LINE } from '@/lib/editorLayers';
import { useEditorStore } from './editorStore';
import { THIS_FRAME_LABEL, allFramesLabel, hexFromRgb, rgbFromHex, scopeKeyTarget, type Rgb } from '@/lib/replaceColor';
import {
  APPLY_COPY_LABEL,
  APPLY_LABEL,
  COPY_REMOVE_HINT,
  CURRENT_COLOR_LABEL,
  GO_TO_PALETTES_LABEL,
  KEEP_LABEL,
  KEEP_THIS_COLOR_LABEL,
  KEPT_LABEL,
  LIST_NOTE,
  MATCH_LABEL,
  MATCH_TO_LABEL,
  NO_COLORS_CHANGE_LINE,
  NO_PALETTE_LINE,
  REMAP_LEAD,
  REMAP_ROW_CAP,
  REMAP_TITLE,
  SHOW_ORIGINAL_LABEL,
  capLine,
  changeLabel,
  colorsChangeLine,
  copyAddedLine,
  effectiveMapping,
  keepLabel,
  keyOf,
  lockLabel,
  matchedLine,
  nearestMapping,
  pxLabel,
  recoloredLine,
  rgbOfKey,
  selectedFramesLabel,
  targetMenuLabel,
  type ColorKey,
  type RemapScope,
} from '@/lib/paletteRemap';
import { CANCEL_LABEL } from '@/lib/editorFrames';
import { pixelsToPngDataUrl } from '@/lib/editorImage';
import type { SavedPalette } from '@/lib/palettes';
import { layersWithOutside, otherLayersLine, snapScope } from '@/lib/projectPalette';

interface Props {
  layout: 'panel' | 'sheet';
  /** The saved palettes (ED-09), for "Match to" and the targets' menu. */
  palettes: readonly SavedPalette[];
  /** The picture's own colors (#rrggbb), the targets' menu with no palette. */
  imageColors: readonly string[];
  /** The editor's current color as #rrggbb. */
  currentColor: string;
  /** Only when the editor was opened from an animation: writes a new
   *  animation on Upload & Slice and gives its name, or null. */
  onApplyCopy?: (copies: { dataUrl: string; durationMs: number }[]) => string | null;
  /** Each frame in scope that changes, remapped, by id; null shows the
   *  frames as they are. */
  onPreview: (previews: ReadonlyMap<string, Uint8ClampedArray> | null) => void;
  /** Cancel, or after Apply with its status line. */
  onClose: (line: string | null) => void;
  /** Opens the palette menu under Color. */
  onGoToPalettes: () => void;
  /** Project palette, slice P4 ("Preview snap"): open on this saved
   *  palette with its targets already matched, as "Match to" would. */
  matchOnOpen?: string;
}

const hexOf = (c: ColorKey) => hexFromRgb(rgbOfKey(c));
const keyOfHex = (hex: string): ColorKey | null => {
  const c = rgbFromHex(hex.slice(0, 7));
  return c ? keyOf(c[0], c[1], c[2]) : null;
};
// "Remove it on Upload & Slice" is said with the first copy of a visit.
let copyHintSaid = false;

export default function EditorRemapColors({ layout, palettes, imageColors, currentColor, onApplyCopy, onPreview, onClose, onGoToPalettes, matchOnOpen }: Props) {
  const frameCount = useEditorStore((s) => s.frames.length);
  const selectedCount = useEditorStore((s) => s.selectedFrameIds.length);
  const selectedKey = useEditorStore((s) => s.selectedFrameIds.join('|'));
  const revision = useEditorStore((s) => s.revision);
  const activeFrame = useEditorStore((s) => s.activeFrame);
  // Layers L1: the colors and the plan read the layer drawn on (AUDIT
  // layers-l1 r1 MED-3).
  const activeLayer = useEditorStore((s) => s.activeLayer);

  // "Selected frames" starts chosen while the strip has a selection, else
  // every frame, since the job is a whole animation (DESIGN's section 2).
  const [scope, setScope] = useState<RemapScope>(() => {
    const st = useEditorStore.getState();
    return snapScope(st.selectedFrameIds.length, st.frames.length);
  });
  const effectiveScope: RemapScope =
    scope === 'selected' && selectedCount < 2 ? (frameCount > 1 ? 'all' : 'frame') : scope === 'all' && frameCount < 2 ? 'frame' : scope;

  // Opened by "Preview snap" (P4): the targets start matched to that
  // palette, so the preview shows the snap at once; one read at opening.
  const [opening] = useState(() => {
    const pal = matchOnOpen ? palettes.find((p) => p.id === matchOnOpen) ?? null : null;
    if (!pal) return null;
    const st = useEditorStore.getState();
    const keys = st.remapColorsIn(effectiveScope).map((c) => c.key);
    const cols = pal.colors.map((h) => rgbFromHex(h)).filter((c): c is Rgb => c !== null);
    // The other shown art layers still holding colors outside it, in these
    // frames: this snap leaves them, so the line names them (AUDIT p4 r1 M1).
    const live = st.getFrames();
    const ids = new Set(st.selectedFrameIds);
    const frames = effectiveScope === 'all' ? live : effectiveScope === 'selected' ? live.filter((f) => ids.has(f.id)) : live.slice(st.activeFrame, st.activeFrame + 1);
    const others = layersWithOutside(frames, st.layers, st.activeLayer, pal.colors);
    return { targets: nearestMapping(keys, cols, new Set()), line: matchedLine(keys.length, pal.name), others };
  });
  const [targets, setTargets] = useState<ReadonlyMap<ColorKey, ColorKey>>(() => opening?.targets ?? new Map());
  const [locked, setLocked] = useState<ReadonlySet<ColorKey>>(new Set());
  const [paletteId, setPaletteId] = useState<string | null>(matchOnOpen ?? palettes[0]?.id ?? null);
  const palette = palettes.find((p) => p.id === paletteId) ?? palettes[0] ?? null;
  const [matchLine, setMatchLine] = useState(opening?.line ?? '');
  // Layers L2: a copy is a picture Save would write; with nothing that
  // saves showing it refuses with Save's line (AUDIT layers-l2 r1 H1, L8).
  const [copyLine, setCopyLine] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<ColorKey | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [holding, setHolding] = useState(false);

  // The colors in scope, most used first; they do not change with targets.
  const colors = useMemo(() => {
    void revision;
    void activeFrame;
    void activeLayer;
    void selectedKey;
    return useEditorStore.getState().remapColorsIn(effectiveScope);
  }, [effectiveScope, revision, activeFrame, activeLayer, selectedKey]);
  // AUDIT main sweep M1 (DESIGN 2026-12-22-125): an empty list says why when
  // what shows sits on another layer, or only on reference layers.
  const elsewhere = useMemo(() => {
    void revision;
    void activeFrame;
    void activeLayer;
    void selectedKey;
    return colors.length === 0 ? useEditorStore.getState().remapElsewhere(effectiveScope) : null;
  }, [colors, effectiveScope, revision, activeFrame, activeLayer, selectedKey]);
  const mapping = useMemo(() => effectiveMapping(colors.map((c) => c.key), targets, locked), [colors, targets, locked]);
  // What would change, read afresh as the frames or the targets change.
  const plan = useMemo(() => {
    void revision;
    void activeLayer;
    return useEditorStore.getState().remapPlan({ mapping, scope: effectiveScope });
  }, [mapping, effectiveScope, revision, activeLayer]);
  const original = showOriginal || holding;
  useEffect(() => { onPreview(original ? null : plan.previews); }, [plan, original, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  const changing = mapping.size;
  const line = changing === 0 ? NO_COLORS_CHANGE_LINE : colorsChangeLine(changing, plan.frames);
  // The count is said once, half a second after the last change.
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSpoken(line), 500);
    return () => clearTimeout(t);
  }, [line]);

  const canApply = changing > 0 && plan.pixels > 0;
  const apply = () => {
    if (!canApply) return;
    const r = useEditorStore.getState().remapColors({ mapping, scope: effectiveScope });
    onClose(r.pixels > 0 ? recoloredLine(changing, r.frames) : null);
  };
  const applyCopy = () => {
    if (!canApply || !onApplyCopy) return;
    const st = useEditorStore.getState();
    const held = st.saveHeld();
    if (held) { setCopyLine(held); return; }
    // REV layers-l2 REV-L1: with a hidden or reference layer drawn on, the
    // copies would equal the frames; say why, as Apply does.
    const blocked = copyRefusal(st.layers[st.activeLayer]);
    if (blocked) { setCopyLine(blocked); return; }
    const r = st.remapCopies({ mapping, scope: effectiveScope });
    if (r.copies.length === 0) return;
    const name = onApplyCopy(r.copies.map((c) => ({ dataUrl: pixelsToPngDataUrl(c.pixels, st.width, st.height), durationMs: c.durationMs })));
    if (!name) return;
    const hint = copyHintSaid ? '' : ` ${COPY_REMOVE_HINT}`;
    copyHintSaid = true;
    onClose(copyAddedLine(name) + hint);
  };

  // "Match to": every color in scope, listed or not, takes its nearest
  // palette color; locked colors keep themselves.
  const match = () => {
    if (!palette) return;
    const cols = palette.colors.map((h) => rgbFromHex(h)).filter((c): c is Rgb => c !== null);
    const m = nearestMapping(colors.map((c) => c.key), cols, locked);
    setTargets(m);
    setMatchLine(matchedLine(colors.filter((c) => !locked.has(c.key)).length, palette.name));
  };
  // A row's target button takes the focus back when its menu closes.
  const focusTarget = (c: ColorKey) => requestAnimationFrame(() => regionRef.current?.querySelector<HTMLElement>(`[data-remap-target="${c}"]`)?.focus());
  const setTarget = (from: ColorKey, to: ColorKey) => {
    setTargets((t) => new Map(t).set(from, to));
    setMenuFor(null);
    focusTarget(from);
  };
  const toggleLock = (c: ColorKey) => {
    setLocked((l) => {
      const n = new Set(l);
      if (n.has(c)) n.delete(c); else n.add(c);
      return n;
    });
    setMenuFor((m) => (m === c ? null : m));
  };

  // Opening it moves the focus in (its top brought into view first).
  const regionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      regionRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      regionRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Escape closes an open target menu, else is Cancel; a list opened over
  // the editor (the keys list) takes its own Escape.
  const closeRef = useRef(onClose);
  const menuRef = useRef<ColorKey | null>(null);
  useEffect(() => { closeRef.current = onClose; menuRef.current = menuFor; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const modal = (e.target as Element | null)?.closest?.('[aria-modal="true"]');
      if (modal && regionRef.current && !modal.contains(regionRef.current)) return;
      e.preventDefault();
      e.stopPropagation();
      if (menuRef.current !== null) {
        const at = menuRef.current;
        setMenuFor(null);
        focusTarget(at);
        return;
      }
      closeRef.current(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // "Show original": a toggle, and a press held with the pointer shows the
  // frames as they are until it is let go.
  const holdTimer = useRef<number | null>(null);
  const held = useRef(false);
  const startHold = () => {
    held.current = false;
    holdTimer.current = window.setTimeout(() => { held.current = true; setHolding(true); }, 350);
  };
  const endHold = useCallback(() => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setHolding(false);
  }, []);
  useEffect(() => endHold, [endHold]);

  // A target's menu: opening it moves the focus to the current target (or
  // the first color); the arrow keys, Home and End move between its items;
  // Tab closes it; Escape closes it back to its button (above).
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (menuFor === null) return;
    const id = requestAnimationFrame(() => {
      const menu = listRef.current?.querySelector<HTMLElement>(`[data-remap-menu-for="${menuFor}"]`);
      const current = menu?.querySelector<HTMLElement>('[role="menuitem"][data-current]');
      (current ?? menu?.querySelector<HTMLElement>('[role="menuitem"]'))?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [menuFor]);
  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') { setMenuFor(null); return; }
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const at = items.indexOf(document.activeElement as HTMLElement);
    let to: number;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        to = (at + 1) % items.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        to = (at - 1 + items.length) % items.length;
        break;
      case 'Home':
        to = 0;
        break;
      case 'End':
        to = items.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    items[to]?.focus();
  };

  // The scope switch: one Tab stop, moved by the arrow keys.
  const scopes: [RemapScope, string][] = [
    ['frame', THIS_FRAME_LABEL],
    ...(selectedCount > 1 ? [['selected', selectedFramesLabel(selectedCount)] as [RemapScope, string]] : []),
    ...(frameCount > 1 ? [['all', allFramesLabel(frameCount)] as [RemapScope, string]] : []),
  ];
  const scopeRef = useRef<HTMLDivElement>(null);
  const onScopeKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const at = scopes.findIndex(([id]) => id === effectiveScope);
    const next = scopeKeyTarget(e.key, at, scopes.length);
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    setScope(scopes[next][0]);
    scopeRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  const sheet = layout === 'sheet';
  const touch = sheet ? 'min-h-11' : 'min-h-8 pointer-coarse:min-h-11';
  const square = sheet ? 'w-11 h-11' : 'w-8 h-8 pointer-coarse:w-11 pointer-coarse:h-11';
  const menuColors = useMemo(() => {
    const list = palette ? palette.colors : imageColors;
    return [...new Set(list.map((h) => h.slice(0, 7).toLowerCase()))];
  }, [palette, imageColors]);
  const paletteSelectId = useId();
  const rows = colors.slice(0, REMAP_ROW_CAP);
  const swatch = (hex: string, dim = false) => (
    <span aria-hidden="true" className={`inline-block w-5 h-5 rounded-sm border border-border-default shrink-0 ${dim ? 'opacity-40' : ''}`} style={{ backgroundColor: hex }} />
  );

  return (
    <div ref={regionRef} tabIndex={-1} role="region" aria-label={REMAP_TITLE} data-remap-colors={layout} className="flex flex-col gap-3 outline-none scroll-mt-3">
      <div className={sheet ? 'text-sm font-mono font-semibold text-text-primary' : 'text-[9px] font-mono text-text-muted uppercase tracking-wider'}>{REMAP_TITLE}</div>
      <p className="text-xs font-mono text-text-muted leading-relaxed">{REMAP_LEAD}</p>

      {scopes.length > 1 && (
        <div ref={scopeRef} role="radiogroup" aria-label="Scope" onKeyDown={onScopeKey} className="flex flex-wrap gap-1">
          {scopes.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={effectiveScope === id}
              tabIndex={effectiveScope === id ? 0 : -1}
              onClick={() => setScope(id)}
              className={`${touch} px-2 rounded border text-xs font-mono cursor-pointer ${effectiveScope === id ? 'border-accent-amber bg-accent-amber/15 text-accent-amber' : 'border-border-default text-text-primary hover:bg-bg-hover'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {palettes.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <label htmlFor={paletteSelectId} className="text-xs font-mono text-text-secondary shrink-0">{MATCH_TO_LABEL}</label>
            <select
              id={paletteSelectId}
              value={palette?.id ?? ''}
              onChange={(e) => setPaletteId(e.target.value)}
              className={`${touch} flex-1 min-w-0 px-1 rounded border border-border-default bg-bg-elevated text-xs font-mono text-text-primary cursor-pointer`}
            >
              {palettes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" onClick={match} className={`${touch} px-3 rounded border border-border-default text-xs font-mono text-text-primary hover:bg-bg-hover cursor-pointer`}>
              {MATCH_LABEL}
            </button>
          </div>
          <p role="status" aria-live="polite" className="text-xs font-mono text-text-muted min-h-4">{matchLine}</p>
          {opening && opening.others.length > 0 && paletteId === matchOnOpen && (
            <p role="status" data-remap-other-layers="" className="text-xs font-mono text-text-primary leading-relaxed">{otherLayersLine(opening.others)}</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-mono text-text-muted leading-relaxed">{NO_PALETTE_LINE}</p>
          <button type="button" onClick={onGoToPalettes} className={`${touch} self-start px-1 rounded text-xs font-mono text-accent-amber underline underline-offset-2 cursor-pointer`}>
            {GO_TO_PALETTES_LABEL}
          </button>
        </div>
      )}

      <ul ref={listRef} className="flex flex-col gap-2" aria-label={REMAP_TITLE}>
        {rows.map(({ key: c, count }) => {
          const hex = hexOf(c);
          const isLocked = locked.has(c);
          const to = mapping.get(c);
          const toHex = to !== undefined ? hexOf(to) : null;
          return (
            <li key={c} data-remap-row={hex} className={sheet ? 'flex flex-col gap-1' : 'flex flex-col gap-1'}>
              <div className={sheet ? 'flex items-center gap-2' : 'flex flex-col gap-1'}>
                <div className="flex items-center gap-2 min-w-0">
                  {swatch(hex)}
                  <span className="text-xs font-mono text-text-primary tabular-nums">{hex}</span>
                  <span className="text-xs font-mono text-text-muted tabular-nums">{pxLabel(count)}</span>
                </div>
                <div className={`flex items-center gap-1.5 ${sheet ? 'ml-auto' : ''}`}>
                  <ArrowRight size={14} aria-hidden="true" className="text-text-muted shrink-0" />
                  <button
                    type="button"
                    data-remap-target={c}
                    aria-label={isLocked || !toHex ? keepLabel(hex) : changeLabel(hex, toHex)}
                    aria-haspopup="menu"
                    aria-expanded={menuFor === c}
                    aria-disabled={isLocked || undefined}
                    onClick={() => { if (!isLocked) setMenuFor((m) => (m === c ? null : c)); }}
                    className={`${touch} flex items-center gap-1.5 px-2 rounded border border-border-default text-xs font-mono ${isLocked ? 'text-text-muted cursor-not-allowed' : 'text-text-primary hover:bg-bg-hover cursor-pointer'}`}
                  >
                    {isLocked ? KEPT_LABEL : toHex ? (<>{swatch(toHex)}<span className="tabular-nums">{toHex}</span></>) : (<>{swatch(hex, true)}<span className="text-text-muted">{KEEP_LABEL}</span></>)}
                  </button>
                  <button
                    type="button"
                    aria-pressed={isLocked}
                    aria-label={lockLabel(hex)}
                    onClick={() => toggleLock(c)}
                    className={`${square} flex items-center justify-center rounded border cursor-pointer ${isLocked ? 'border-accent-amber bg-accent-amber/15 text-accent-amber' : 'border-border-default text-text-muted hover:bg-bg-hover'}`}
                  >
                    {isLocked ? <Lock size={14} aria-hidden="true" /> : <LockOpen size={14} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              {menuFor === c && !isLocked && (
                <div role="menu" aria-label={targetMenuLabel(hex)} data-remap-menu={hex} data-remap-menu-for={c} onKeyDown={onMenuKey} className="flex flex-col gap-1.5 p-2 rounded border border-border-default bg-bg-elevated">
                  <div className={sheet ? 'grid grid-cols-5 gap-2' : 'grid grid-cols-6 gap-1 pointer-coarse:grid-cols-5 pointer-coarse:gap-2'}>
                    {menuColors.map((h) => (
                      <button
                        key={h}
                        type="button"
                        role="menuitem"
                        aria-label={h}
                        data-current={toHex === h || undefined}
                        onClick={() => { const k = keyOfHex(h); if (k !== null) setTarget(c, k); }}
                        className={`${square} rounded-sm border border-border-default cursor-pointer`}
                        style={{ backgroundColor: h }}
                      />
                    ))}
                  </div>
                  <button type="button" role="menuitem" onClick={() => { const k = keyOfHex(currentColor); if (k !== null) setTarget(c, k); }} className={`${touch} flex items-center gap-2 px-2 rounded text-xs font-mono text-text-primary hover:bg-bg-hover cursor-pointer`}>
                    {swatch(currentColor.slice(0, 7))}{CURRENT_COLOR_LABEL}
                  </button>
                  <button type="button" role="menuitem" onClick={() => setTarget(c, c)} className={`${touch} px-2 text-left rounded text-xs font-mono text-text-primary hover:bg-bg-hover cursor-pointer`}>
                    {KEEP_THIS_COLOR_LABEL}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {elsewhere && <p role="status" data-remap-elsewhere={elsewhere} className="text-xs font-mono text-text-primary leading-relaxed">{elsewhere === 'reference' ? REMAP_REFERENCE_ONLY_LINE : REMAP_OTHER_LAYER_LINE}</p>}
      {colors.length > REMAP_ROW_CAP && <p className="text-xs font-mono text-text-muted leading-relaxed">{capLine(colors.length)}</p>}
      <p className="text-xs font-mono text-text-muted leading-relaxed">{LIST_NOTE}</p>

      <div className="flex items-center gap-2">
        <p className="flex-1 text-xs font-mono text-text-primary leading-relaxed" aria-hidden="true">{line}</p>
        <button
          type="button"
          aria-pressed={original}
          onPointerDown={startHold}
          onPointerUp={endHold}
          onPointerCancel={endHold}
          onPointerLeave={endHold}
          onClick={() => { if (held.current) { held.current = false; return; } setShowOriginal((v) => !v); }}
          className={`${touch} shrink-0 px-2 rounded border text-xs font-mono cursor-pointer ${original ? 'border-accent-amber bg-accent-amber/15 text-accent-amber' : 'border-border-default text-text-primary hover:bg-bg-hover'}`}
        >
          {SHOW_ORIGINAL_LABEL}
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{spoken}</p>
      <p role="status" aria-live="polite" data-copy-line="" className="text-xs font-mono text-amber-300 min-h-[1px]">{copyLine ?? ''}</p>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onClose(null)} className={`${touch} px-3 rounded border border-border-default text-xs font-mono text-text-primary hover:bg-bg-hover cursor-pointer`}>
          {CANCEL_LABEL}
        </button>
        {onApplyCopy && (
          <button
            type="button"
            onClick={applyCopy}
            aria-disabled={!canApply || undefined}
            className={`${touch} px-3 rounded border text-xs font-mono ${canApply ? 'border-accent-amber text-accent-amber hover:bg-accent-amber/10 cursor-pointer' : 'border-border-default text-text-muted cursor-not-allowed'}`}
          >
            {APPLY_COPY_LABEL}
          </button>
        )}
        <button
          type="button"
          onClick={apply}
          aria-disabled={!canApply || undefined}
          className={`${touch} px-3 rounded text-xs font-mono font-semibold ${canApply ? 'bg-accent-amber text-bg-primary hover:brightness-110 cursor-pointer' : 'bg-accent-amber/30 text-bg-primary/70 cursor-not-allowed'}`}
        >
          {APPLY_LABEL}
        </button>
      </div>
    </div>
  );
}
