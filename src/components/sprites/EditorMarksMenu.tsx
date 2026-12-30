'use client';

/**
 * "Show marks" (DESIGN design/editor-panel.md, pick 7): one button where
 * the rail had "Show leftover background" and "Show white edge", opening a
 * short menu: "Leftover background" (white edge is part of it since DESIGN's
 * ticket leftover-on-open, draft 6, section 7) and, with a project palette,
 * "Colors outside the project palette". One set of marks at a time;
 * choosing the one showing hides it.
 *
 * On the rail the menu opens beside the button, fixed to the window, since
 * the rail scrolls and would clip it. In the phone's More sheet it opens in
 * place, under the button.
 *
 * Keys: Arrow keys, Home and End move; Enter or Space chooses; Escape closes
 * and puts focus back on the button; Tab or a press outside closes.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { SHOW_MARKS_LABEL, markLabel, type MarkKind } from '@/lib/editorPanel';

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber';

export default function EditorMarksMenu({
  where,
  offered,
  showing,
  onChoose,
  disabled,
  buttonClass,
  icon,
  describedBy,
  onOpenChange,
}: {
  where: 'rail' | 'sheet';
  offered: MarkKind[];
  showing: MarkKind | null;
  onChoose: (kind: MarkKind) => void;
  disabled: boolean;
  buttonClass: string;
  icon: ReactNode;
  /** The rail's tool card, which names the button on hover. */
  describedBy?: string;
  /** The menu opened or closed: the editor's one-key tools wait while it
   *  is open (REV 2026-12-29-199, 3). */
  onOpenChange?: (open: boolean) => void;
}) {
  const [opened, setOpen] = useState(false);
  // The button goes disabled (no pixels): the menu goes with it.
  const open = opened && !disabled;
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);

  // Beside the rail's button, kept inside the window.
  useLayoutEffect(() => {
    const m = menuRef.current;
    if (!open || where !== 'rail' || !m) return;
    const b = buttonRef.current?.getBoundingClientRect();
    if (!b) return;
    m.style.left = `${b.right + 8}px`;
    m.style.top = `${Math.max(8, Math.min(b.top, window.innerHeight - m.getBoundingClientRect().height - 8))}px`;
  }, [open, where]);

  // Focus the item showing, or the first, once the menu is there.
  useEffect(() => {
    if (!open) return;
    const list = items();
    const i = Math.max(0, list.findIndex((el) => el.getAttribute('aria-checked') === 'true'));
    list[i]?.focus();
  }, [open]);

  // A press outside closes it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = list.length;
      list[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      list[e.key === 'Home' ? 0 : list.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const menu = open && (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label={SHOW_MARKS_LABEL}
      data-marks-menu={where}
      onKeyDown={onKey}
      style={where === 'rail' ? { position: 'fixed', top: -9999, left: -9999 } : undefined}
      className={`z-40 flex flex-col min-w-56 rounded border border-border-default bg-bg-secondary p-1 shadow-lg ${where === 'sheet' ? 'col-span-full' : ''}`}
    >
      {offered.map((kind) => (
        <button
          key={kind}
          type="button"
          role="menuitemradio"
          aria-checked={showing === kind}
          data-mark-item={kind}
          onClick={() => { onChoose(kind); close(true); }}
          className={`flex items-center gap-2 w-full text-left px-2 py-1.5 min-h-8 pointer-coarse:min-h-11 rounded text-xs font-mono text-text-secondary hover:bg-bg-hover hover:text-text-primary focus:bg-bg-hover cursor-pointer ${FOCUS_RING}`}
        >
          <span className="w-3.5 shrink-0 text-accent-amber" aria-hidden="true">{showing === kind ? <Check size={14} /> : null}</span>
          {markLabel(kind)}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={SHOW_MARKS_LABEL}
        aria-describedby={describedBy}
        data-marks-button={where}
        data-showing={showing ?? undefined}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={buttonClass}
      >
        {icon}
        {where === 'sheet' && <span>{SHOW_MARKS_LABEL}</span>}
      </button>
      {menu}
    </>
  );
}
