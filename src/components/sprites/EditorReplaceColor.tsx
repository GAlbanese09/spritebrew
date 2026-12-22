'use client';

/**
 * ED-06, Replace color (DESIGN 2026-12-01-056): the panel that takes the
 * Tool group's place (a sheet on a phone) until Replace or Cancel. From
 * (picked from the picture), To, Fill's tolerance, a scope when there is a
 * choice, the count of pixels that will change, and Cancel and Replace.
 * The picture is marked, never changed, until Replace; Escape is Cancel.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { OTHER_LAYER_LINE } from '@/lib/editorLayers';
import { useEditorStore } from './editorStore';
import { FILL_TOLERANCE_MAX, EXACT_LABEL, TOLERANCE_LABEL } from '@/lib/editorTools';
import {
  FROM_LABEL,
  NO_MATCH_LINE,
  PICK_A_COLOR_LABEL,
  PICK_FROM_PICTURE_LABEL,
  REPLACE_LABEL,
  REPLACE_TITLE,
  SELECTION_LABEL,
  THIS_FRAME_LABEL,
  TO_LABEL,
  USE_CURRENT_LABEL,
  allFramesLabel,
  replacedLine,
  rgbFromHex,
  scopeKeyTarget,
  willChangeLine,
  type ReplaceScope,
} from '@/lib/replaceColor';
import { CANCEL_LABEL } from '@/lib/editorFrames';

interface Props {
  /** From's color ("#rrggbb"), or null before one is picked. */
  from: string | null;
  /** Layers L2: From was picked where the layer drawn on holds another
   *  color (DESIGN 2026-12-22-012). */
  fromOther?: boolean;
  /** "Pick from the picture" is on: the next press on the canvas sets From. */
  picking: boolean;
  onPickingChange: (on: boolean) => void;
  to: string;
  onToChange: (hex: string) => void;
  /** The editor's current color as #rrggbb, for "Use current color". */
  currentColor: string;
  /** Fill's tolerance, shared (DESIGN -056). */
  tolerance: number;
  onToleranceChange: (n: number) => void;
  /** The preview's marks on the frame showing (null: none). */
  onPreview: (mask: Uint8Array | null) => void;
  /** Cancel, or after Replace with its status line. */
  onClose: (replaced: string | null) => void;
  layout: 'panel' | 'sheet';
  /** 'all' from Fill's "Replace this color everywhere"; otherwise the
   *  selection while there is one, or this frame. */
  initialScope?: ReplaceScope;
}

export default function EditorReplaceColor({ from, fromOther = false, picking, onPickingChange, to, onToChange, currentColor, tolerance, onToleranceChange, onPreview, onClose, layout, initialScope }: Props) {
  const frameCount = useEditorStore((s) => s.frames.length);
  const hasSelection = useEditorStore((s) => s.selection !== null && s.floating === null);
  const revision = useEditorStore((s) => s.revision);
  const activeFrame = useEditorStore((s) => s.activeFrame);
  // Layers L1: the plan reads the layer drawn on (AUDIT layers-l1 r1 MED-3).
  const activeLayer = useEditorStore((s) => s.activeLayer);
  // "Selection" starts chosen while there is one; otherwise this frame.
  const [scope, setScope] = useState<ReplaceScope>(() => {
    if (initialScope) return initialScope;
    const st = useEditorStore.getState();
    return st.selection && !st.floating ? 'selection' : 'frame';
  });
  const effectiveScope: ReplaceScope = scope === 'selection' && !hasSelection ? 'frame' : scope === 'all' && frameCount < 2 ? 'frame' : scope;
  const fromRgb = from ? rgbFromHex(from) : null;
  const toRgb = rgbFromHex(to);

  // What would change, read afresh as the picture, the frame or the options
  // change. Nothing is changed by reading it.
  const plan = useMemo(() => {
    void revision;
    void activeFrame;
    void activeLayer;
    if (!fromRgb) return { mask: null, pixels: 0, frames: 0 };
    return useEditorStore.getState().replacePlan({ from: fromRgb, tolerance, scope: effectiveScope });
    // fromRgb is derived from `from`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, tolerance, effectiveScope, revision, activeFrame, activeLayer]);
  useEffect(() => { onPreview(plan.mask); }, [plan, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  const line = !fromRgb ? '' : plan.pixels === 0 ? (fromOther ? OTHER_LAYER_LINE : NO_MATCH_LINE) : willChangeLine(plan.pixels, plan.frames, effectiveScope !== 'all');
  // The count is said once, half a second after the last change.
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSpoken(line), 500);
    return () => clearTimeout(t);
  }, [line]);

  const canReplace = !!fromRgb && !!toRgb && plan.pixels > 0;
  const replace = () => {
    if (!canReplace || !fromRgb || !toRgb) return;
    const r = useEditorStore.getState().replaceColor({ from: fromRgb, to: toRgb, tolerance, scope: effectiveScope });
    onClose(r.pixels > 0 ? replacedLine(r.pixels, r.frames) : null);
  };

  // Opening it moves the focus in, so the keys and a screen reader start
  // here.
  const regionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Opened from the foot of the side panel, its top may be scrolled out
    // of view: bring it in first.
    const id = requestAnimationFrame(() => {
      regionRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      regionRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Escape is Cancel, before the editor's own Escape.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A list or question opened over the editor (the keys list, say)
      // takes its own Escape.
      const modal = (e.target as Element | null)?.closest?.('[aria-modal="true"]');
      if (modal && regionRef.current && !modal.contains(regionRef.current)) return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const tolId = useId();
  const toId = useId();
  const scopes: [ReplaceScope, string][] = [
    ['frame', THIS_FRAME_LABEL],
    ...(frameCount > 1 ? [['all', allFramesLabel(frameCount)] as [ReplaceScope, string]] : []),
    ...(hasSelection ? [['selection', SELECTION_LABEL] as [ReplaceScope, string]] : []),
  ];
  const touch = layout === 'sheet' ? 'min-h-11' : 'min-h-8 pointer-coarse:min-h-11';
  // The scope switch is one Tab stop; the arrow keys, Home and End move the
  // choice and the focus with it (AUDIT -087 L2, as the timeline's list).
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
  const swatch = (hex: string | null) => (
    <span
      aria-hidden="true"
      className="inline-block w-6 h-6 rounded border border-border-default shrink-0"
      style={hex ? { backgroundColor: hex } : { backgroundImage: 'linear-gradient(45deg, #2a2725 25%, transparent 25%, transparent 75%, #2a2725 75%)', backgroundSize: '8px 8px' }}
    />
  );

  // On a phone, while picking, the sheet holds only its title, From and
  // Cancel, so the picture has the room (DESIGN -081).
  const compact = layout === 'sheet' && picking;
  const fromBlock = (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-mono text-text-secondary">{FROM_LABEL}</span>
      <div className="flex items-center gap-2">
        {swatch(from)}
        <span data-replace-from="" className="text-xs font-mono text-text-primary tabular-nums">{from ?? ''}</span>
        {from === null && <span className="text-xs font-mono text-text-muted">{PICK_A_COLOR_LABEL}</span>}
      </div>
      <button
        type="button"
        aria-pressed={picking}
        onClick={() => onPickingChange(!picking)}
        className={`${touch} self-start px-2 rounded border text-xs font-mono cursor-pointer ${picking ? 'border-accent-amber bg-accent-amber/15 text-accent-amber' : 'border-border-default text-text-primary hover:bg-bg-hover'}`}
      >
        {PICK_FROM_PICTURE_LABEL}
      </button>
    </div>
  );
  const toBlock = (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={toId} className="text-[11px] font-mono text-text-secondary">{TO_LABEL}</label>
      <div className="flex items-center gap-2">
        <input
          id={toId}
          type="color"
          value={to}
          onChange={(e) => onToChange(e.target.value)}
          className={`block w-10 h-10 ${layout === 'sheet' ? 'w-11 h-11' : 'pointer-coarse:w-11 pointer-coarse:h-11'} rounded border border-border-default cursor-pointer appearance-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-sm`}
        />
        <span className="text-xs font-mono text-text-primary tabular-nums">{to}</span>
      </div>
      <button
        type="button"
        onClick={() => onToChange(currentColor.toLowerCase())}
        className={`${touch} self-start px-2 rounded border border-border-default text-xs font-mono text-text-primary hover:bg-bg-hover cursor-pointer`}
      >
        {USE_CURRENT_LABEL}
      </button>
    </div>
  );

  return (
    <div ref={regionRef} tabIndex={-1} role="region" aria-label={REPLACE_TITLE} data-replace-color={layout} className="flex flex-col gap-3 outline-none scroll-mt-3">
      <div className={layout === 'sheet' ? 'text-sm font-mono font-semibold text-text-primary' : 'text-[9px] font-mono text-text-muted uppercase tracking-wider'}>{REPLACE_TITLE}</div>

      {compact ? fromBlock : (
        <div className={layout === 'sheet' ? 'grid grid-cols-2 gap-3' : 'flex flex-col gap-3'}>
          {fromBlock}
          {toBlock}
        </div>
      )}

      {!compact && (
        <div className={`flex items-center gap-2 ${touch}`}>
          <label htmlFor={tolId} className="text-[11px] font-mono text-text-secondary">{TOLERANCE_LABEL}</label>
          <input
            id={tolId}
            type="range"
            min={0}
            max={FILL_TOLERANCE_MAX}
            value={tolerance}
            onChange={(e) => onToleranceChange(Number(e.target.value))}
            aria-valuetext={tolerance === 0 ? EXACT_LABEL : String(tolerance)}
            className={`flex-1 min-w-0 ${layout === 'sheet' ? 'min-h-11' : 'pointer-coarse:min-h-11'} accent-[var(--accent-amber)] cursor-pointer`}
          />
          <output htmlFor={tolId} className="w-10 text-right text-[11px] font-mono text-text-primary tabular-nums">
            {tolerance === 0 ? EXACT_LABEL : tolerance}
          </output>
        </div>
      )}

      {!compact && scopes.length > 1 && (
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

      {!compact && <p className="text-xs font-mono text-text-primary leading-relaxed min-h-4" aria-hidden="true">{line}</p>}
      <p className="sr-only" role="status" aria-live="polite">{spoken}</p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onClose(null)}
          className={`${touch} px-3 rounded border border-border-default text-xs font-mono text-text-primary hover:bg-bg-hover cursor-pointer`}
        >
          {CANCEL_LABEL}
        </button>
        {!compact && (
          <button
            type="button"
            onClick={replace}
            aria-disabled={!canReplace || undefined}
            className={`${touch} px-3 rounded text-xs font-mono font-semibold ${canReplace ? 'bg-accent-amber text-bg-primary hover:brightness-110 cursor-pointer' : 'bg-accent-amber/30 text-bg-primary/70 cursor-not-allowed'}`}
          >
            {REPLACE_LABEL}
          </button>
        )}
      </div>
    </div>
  );
}
