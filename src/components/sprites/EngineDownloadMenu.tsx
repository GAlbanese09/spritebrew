'use client';

/**
 * "Download for" on an Animate result card (HQ 2026-12-10-031; DESIGN
 * 2026-12-10-035): one button opening a menu of three, Aseprite, Unity and
 * Godot 4, each with its line. The card writes the loop as it plays; this
 * draws the button and the menu and says which item was picked.
 *
 * Keys: Enter, Space or Down on the button open the menu on its first item
 * (none of them while the files are being made); Up and Down move between
 * items, Home and End go to either end, Esc and Tab close it, and Esc gives
 * focus back to the button. A press outside closes it. Items are 44 px tall by touch and 24 by mouse. On a phone the menu
 * opens full width under the button; on a wider window it is 20rem wide and
 * stays inside the window.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { ACTION_LABELS } from '@/lib/resultKind';
import { DOWNLOAD_FOR_NAME, ENGINE_DOWNLOADS, type EngineDownload } from '@/lib/loopExport';

interface Props {
  variant: 'primary' | 'secondary' | 'ghost';
  /** The item being written, if any: its button shows a spinner and every
   *  press is ignored until it finishes. */
  busy: EngineDownload | null;
  onPick: (id: EngineDownload) => void;
}

/** The gap the menu keeps from the window's edges, in px. */
const EDGE = 16;
/** Below this window width (Tailwind's sm) the menu spans the window. */
const PHONE = 640;

export default function EngineDownloadMenu({ variant, busy, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; width?: number }>({ left: 0 });
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);

  // Opens on the first item, so the keys work at once.
  useEffect(() => {
    if (open) itemRefs.current[0]?.focus();
  }, [open]);

  // On a phone the menu spans the window under the button (DESIGN
  // 2026-12-10-035). Wider, it keeps inside the window: when the button sits
  // near the right edge, the menu moves left by what it would overflow.
  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const wrap = wrapRef.current;
    if (!menu || !wrap) return;
    const view = document.documentElement.clientWidth;
    const left = wrap.getBoundingClientRect().left;
    if (view < PHONE) {
      setPlace({ left: EDGE - left, width: view - 2 * EDGE });
      return;
    }
    const width = menu.getBoundingClientRect().width;
    setPlace({ left: Math.min(0, view - EDGE - (left + width)) });
  }, [open]);

  // A press anywhere outside closes it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Nothing opens it while the files are being made, as the button's press
  // does nothing then (AUDIT engine-downloads-1 r1 L3).
  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (busy) return;
    if (e.key === 'ArrowDown' && !open) {
      e.preventDefault();
      setOpen(true);
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => !!el);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => {
      e.preventDefault();
      items[(i + items.length) % items.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'Tab') close(false);
  };

  // A pick closes the menu, also one ignored while the files are being made.
  const pick = (id: EngineDownload) => {
    close(true);
    if (busy) return;
    onPick(id);
  };

  return (
    <div ref={wrapRef} className="relative">
      <Button
        ref={buttonRef}
        variant={variant}
        size="md"
        aria-label={DOWNLOAD_FOR_NAME}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-disabled={busy !== null || undefined}
        aria-busy={busy !== null || undefined}
        className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
        onClick={() => {
          if (busy) return;
          setOpen((o) => !o);
        }}
        onKeyDown={onButtonKey}
      >
        {busy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
        {ACTION_LABELS['download-for']}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={DOWNLOAD_FOR_NAME}
          onKeyDown={onMenuKey}
          style={{ left: place.left, width: place.width }}
          className="absolute top-full z-20 mt-1 w-80 rounded-lg border border-border-default bg-bg-elevated p-1 shadow-lg"
        >
          {ENGINE_DOWNLOADS.map((item, i) => (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => pick(item.id)}
              className="flex w-full min-h-6 pointer-coarse:min-h-11 flex-col items-start rounded px-3 py-1.5 text-left cursor-pointer hover:bg-bg-hover focus:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber"
            >
              <span className="text-sm font-mono font-medium text-text-primary">{item.label}</span>
              <span className="text-xs font-mono text-text-secondary">{item.line}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
