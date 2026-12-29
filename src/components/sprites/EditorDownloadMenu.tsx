'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import { DOWNLOAD_WORDS as W } from '@/lib/editorDownload';

// The editor's Download menu (DESIGN design/editor-crowded.md pick 1,
// design/editor-panel.md; HQ 2026-12-29-083, -100): one header button in
// page mode, "Download", with "Sheet (PNG)" first, then "This frame (PNG)"
// and the Aseprite file, each with a line saying what it gives. Escape or a
// press elsewhere closes it, and the focus goes back to the button.

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber';

export interface DownloadMenuProps {
  frames: number;
  /** The frame showing, counted from 1. */
  frame: number;
  /** The sheet's frames per row, for the line under "Sheet (PNG)". */
  across: number;
  /** The picture's size, under "Image (PNG)" when there are no frames. */
  width: number;
  height: number;
  onSheet: () => void;
  onFrame: () => void;
  onAseprite: () => void;
  /** Held while Remap colors shows its result: the press says why instead. */
  held?: boolean;
  heldClass?: string;
  describedBy?: string;
  /** A press while held: the caller says to apply or cancel first. */
  onHeld?: () => void;
  /** The menu opened or closed: the editor's one-key tools wait while it
   *  is open (REV 2026-12-29-175, nit). */
  onOpenChange?: (open: boolean) => void;
}

export default function EditorDownloadMenu({ frames, frame, across, width, height, onSheet, onFrame, onAseprite, held, heldClass, describedBy, onHeld, onOpenChange }: DownloadMenuProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback((focus: boolean) => {
    setOpen(false);
    if (focus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (e.key === 'Tab') { close(false); return; }
      const list = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      const i = list.indexOf(document.activeElement as HTMLElement);
      if (i < 0) return;
      let to = -1;
      if (e.key === 'ArrowDown') to = (i + 1) % list.length;
      else if (e.key === 'ArrowUp') to = (i - 1 + list.length) % list.length;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = list.length - 1;
      else return;
      e.preventDefault();
      e.stopPropagation();
      list[to]?.focus();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !buttonRef.current?.contains(t)) close(false);
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, close]);

  const pick = (act: () => void) => () => { close(true); act(); };
  const item = (key: string, label: string, line: string, act: () => void) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      data-download-item={key}
      onClick={pick(act)}
      className={`w-full text-left px-3 py-2 min-h-11 md:min-h-0 pointer-coarse:min-h-11 rounded hover:bg-bg-hover focus:bg-bg-hover cursor-pointer ${FOCUS_RING}`}
    >
      <span className="block text-xs font-mono text-text-primary">{label}</span>
      <span className="block text-[11px] font-mono text-text-muted">{line}</span>
    </button>
  );

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-describedby={describedBy}
        aria-disabled={held || undefined}
        data-download-button=""
        onClick={() => { if (held) { onHeld?.(); return; } setOpen((o) => !o); }}
        className={`inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 pointer-coarse:min-h-11 rounded bg-accent-amber text-bg-primary text-xs font-mono font-semibold cursor-pointer ${FOCUS_RING} ${held ? heldClass ?? '' : 'hover:brightness-110'}`}
      >
        <Download size={14} aria-hidden="true" />
        {W.button}
        <ChevronDown size={12} aria-hidden="true" className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div ref={menuRef} id={menuId} role="menu" aria-label={W.button} data-download-menu="" className="absolute right-0 top-full mt-1 z-[60] w-64 max-w-[calc(100vw-2rem)] rounded border border-border-default bg-bg-secondary p-1 shadow-xl flex flex-col">
          {frames > 1
            ? [item('sheet', W.sheet, W.sheetLine(frames, across), onSheet), item('frame', W.frame, W.frameLine(frame), onFrame)]
            : [item('image', W.image, W.imageLine(width, height), onSheet)]}
          {item('aseprite', W.aseprite, W.asepriteLine, onAseprite)}
        </div>
      )}
    </div>
  );
}
