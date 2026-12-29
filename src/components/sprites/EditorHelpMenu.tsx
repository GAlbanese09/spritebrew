'use client';

/**
 * The editor header's "?" (DESIGN 2026-12-29-174, 1; the help ticket's "?",
 * design/tickets/help-page.md; HQ -164, -177). On a fine pointer a short
 * menu named "Help": "Help page (opens in a new tab)", "Keyboard shortcuts"
 * (today's dialog) and "Show tool cards on hover" (today's switch, checked
 * when on). On a touch screen, with no hover cards and no keys, it goes
 * straight to the help page.
 *
 * Keys: Arrow keys, Home and End move; Escape closes and gives the focus
 * back; Tab or a press outside closes.
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, CircleHelp } from 'lucide-react';
import { HELP_MENU } from '@/lib/editorPanel';
import { CARDS_SWITCH_LABEL } from '@/lib/editorToolCards';
import { KEYS_LINK_LABEL } from '@/lib/editorToolbar';

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber';
const BUTTON = `shrink-0 flex items-center justify-center min-h-11 min-w-11 md:min-h-8 md:min-w-8 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11 rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`;
const ITEM = `flex items-center gap-2 w-full text-left px-2 py-1.5 min-h-8 rounded text-xs font-mono text-text-secondary hover:bg-bg-hover hover:text-text-primary focus:bg-bg-hover cursor-pointer ${FOCUS_RING}`;

export default function EditorHelpMenu({
  coarse,
  onKeys,
  cardsOn,
  onCardsChange,
  onOpenChange,
}: {
  /** A touch screen: the "?" is a plain link to the help page. */
  coarse: boolean;
  onKeys: () => void;
  cardsOn: boolean;
  onCardsChange: (on: boolean) => void;
  /** The menu opened or closed: the editor's one-key tools wait while open. */
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);

  const close = useCallback((focus: boolean) => {
    setOpen(false);
    if (focus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  if (coarse) {
    return (
      <a href={HELP_MENU.href} target="_blank" rel="noopener noreferrer" aria-label={HELP_MENU.pageButton} title={HELP_MENU.pageButton} data-help-button="link" className={BUTTON}>
        <CircleHelp size={16} aria-hidden="true" />
      </a>
    );
  }

  return (
    <div className="relative flex">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={HELP_MENU.label}
        title={HELP_MENU.label}
        data-help-button="menu"
        onClick={() => setOpen((o) => !o)}
        className={`${BUTTON} ${open ? 'bg-bg-hover text-text-primary' : ''}`}
      >
        <CircleHelp size={16} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={HELP_MENU.label}
          data-help-menu=""
          onKeyDown={onKey}
          className="absolute right-0 top-full mt-1 z-50 flex flex-col w-64 rounded border border-border-default bg-bg-secondary p-1 shadow-lg"
        >
          <a role="menuitem" href={HELP_MENU.href} target="_blank" rel="noopener noreferrer" onClick={() => close(false)} data-help-item="page" className={ITEM}>
            <span className="flex-1">{HELP_MENU.page}</span>
          </a>
          <button type="button" role="menuitem" data-help-item="keys" onClick={() => { close(true); onKeys(); }} className={ITEM}>
            <span className="flex-1">{KEYS_LINK_LABEL}</span>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={cardsOn} data-help-item="cards" onClick={() => { onCardsChange(!cardsOn); close(true); }} className={ITEM}>
            <span className="flex-1">{CARDS_SWITCH_LABEL}</span>
            {cardsOn && <Check size={14} aria-hidden="true" className="text-accent-amber" />}
          </button>
        </div>
      )}
    </div>
  );
}
