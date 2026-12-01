'use client';

// The editor's "Keyboard shortcuts" list (DESIGN 2026-11-30-049, 7): opened
// by ? and by a quiet link at the foot of the side panel's Tool group. It
// lists only the keys bound today, grouped Tools, Selection, View and
// History. Inline, not a HeadlessUI Dialog, so it stays inside the editor's
// panel in the frame editor (as the phone sheets do). It takes the focus when
// it opens and gives it back when it closes; Escape closes it alone (caught on
// the window before the frame editor's Dialog hears it); Tab goes round it.

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { nextTrapIndex, tabbableIn } from '@/lib/focusTrap';
import { KEYS_TITLE, keyGroups } from '@/lib/editorToolbar';

export default function EditorKeysDialog({
  onClose,
  returnFocusTo,
  frames = false,
}: {
  onClose: () => void;
  returnFocusTo: RefObject<HTMLElement | null>;
  /** ED-11: list the frame keys (an animation's frames are open). */
  frames?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => keyGroups(/Mac|iPhone|iPad|iPod/.test(navigator.userAgent), frames), [frames]);

  useEffect(() => {
    panelRef.current?.focus();
    const back = returnFocusTo;
    return () => {
      back.current?.focus();
    };
  }, [returnFocusTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = tabbableIn(panel);
      const next = nextTrapIndex(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      e.preventDefault();
      if (next >= 0) items[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" style={{ touchAction: 'none' }}>
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/50" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={KEYS_TITLE}
        tabIndex={-1}
        data-editor-keys=""
        className="relative w-full max-w-lg max-h-[85vh] overflow-y-auto outline-none rounded-xl bg-bg-secondary border border-border-default shadow-2xl p-4"
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-mono font-semibold text-text-primary">{KEYS_TITLE}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer px-2 py-1 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-amber"
          >
            Close
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h4 className="text-[9px] font-mono text-text-muted uppercase tracking-wider mb-1.5">{g.title}</h4>
              <dl className="flex flex-col gap-1">
                {g.rows.map((r) => (
                  <div key={r.name} className="flex items-baseline justify-between gap-3">
                    <dt className="text-[11px] font-mono text-text-secondary">{r.name}</dt>
                    <dd className="text-[11px] font-mono text-text-primary whitespace-nowrap">
                      <kbd className="px-1 py-0.5 rounded border border-border-subtle bg-bg-elevated">{r.keys}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
