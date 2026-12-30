'use client';

// A phone sheet for the editor (DESIGN's tools batch, A5): "More tools" and a
// tool's options slide up from the bottom, as the Colors sheet does, and
// behave as it does (AUDIT editor batch 2 r1, L1 and L2; SB-29). Plain inline
// overlay, not a HeadlessUI Dialog, so it stays inside the editor's panel in
// the frame editor. Closed, it is inert: Tab never lands on its controls.
// Opening it moves the focus in; closing it gives it back to the button that
// opened it. While open, Escape closes the sheet alone (caught on the window
// before the frame editor's Dialog hears it) and Tab goes round its own
// controls. Keys aimed at a question opened over it are left alone.

import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { nextTrapIndex, tabbableIn } from '@/lib/focusTrap';

export default function EditorSheet({
  open,
  onClose,
  label,
  returnFocusTo,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  returnFocusTo: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      sheetRef.current?.focus();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      returnFocusTo.current?.focus();
    }
  }, [open, returnFocusTo]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const sheet = sheetRef.current;
      const target = e.target as Node | null;
      if (!sheet || !(target === document.body || (target && sheet.contains(target)))) return;
      if (e.key === 'Escape') {
        // A menu open in the sheet (the layer menu, "Show marks") closes
        // first, on its own Escape; the sheet stays.
        if (target instanceof Element && target.closest('[role="menu"]')) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = tabbableIn(sheet);
      const next = nextTrapIndex(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      e.preventDefault();
      if (next >= 0) items[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{ touchAction: 'none' }}
        className={`fixed inset-0 z-[105] bg-black/50 transition-opacity duration-200 motion-reduce:transition-none md:hidden ${
          open ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-label={label}
        aria-hidden={!open}
        inert={!open}
        tabIndex={-1}
        data-editor-sheet={label}
        style={{ touchAction: 'pan-y' }}
        className={`fixed inset-x-0 bottom-0 z-[106] md:hidden outline-none flex flex-col gap-3 max-h-[90dvh] overflow-y-auto overscroll-contain bg-bg-secondary border-t border-border-default rounded-t-2xl shadow-2xl px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] transition-transform duration-200 [transition-timing-function:cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
          open ? 'translate-y-0' : 'translate-y-full pointer-events-none'
        }`}
      >
        <div className="mx-auto h-1 w-10 shrink-0 rounded-full bg-border-default" />
        <div className="flex items-center justify-between">
          <span className="text-sm font-mono font-semibold text-text-primary">{label}</span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 text-xs font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer px-2"
          >
            Done
          </button>
        </div>
        {children}
      </div>
    </>
  );
}
