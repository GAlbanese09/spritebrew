'use client';

/**
 * The editor's tool cards (DESIGN's spec design/tickets/editor-tool-cards.md):
 * the name tip and the card that grows from it beside a rail or IMAGE button,
 * and the demo, a strip of frames played in a 192 by 144 box. The words, the
 * timing and the placement are in src/lib/editorToolCards.ts.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Play } from 'lucide-react';
import {
  CARD_FOOTER,
  CardHover,
  DEMO_FPS,
  DEMO_H,
  DEMO_W,
  demoFrames,
  demoLabel,
  demoSrc,
  keyOnShown,
  placeFloat,
  type CardId,
  type HoverState,
} from '@/lib/editorToolCards';

/** The one float's id, for aria-describedby while it is open. */
export const TOOL_FLOAT_ID = 'sb-editor-tool-float';

/** The transparency checkerboard behind the image (Wave 1c): a fixed 16px
 *  screen tile. With onion skin on it moves to the onion layer, which sits
 *  under the image, so the checkerboard stays at the bottom. A demo's box
 *  shows it too until its file loads. */
export const CHECKERBOARD_STYLE = {
  backgroundColor: '#1e1b18',
  backgroundImage:
    'linear-gradient(45deg, #2a2725 25%, transparent 25%, transparent 75%, #2a2725 75%, #2a2725), ' +
    'linear-gradient(45deg, #2a2725 25%, transparent 25%, transparent 75%, #2a2725 75%, #2a2725)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 8px 8px',
} as const;

/** A demo loads once per page; the browser keeps it after that. */
const asked = new Set<string>();
export function preloadDemo(id: string): void {
  const src = demoSrc(id as CardId);
  if (!src || asked.has(src) || typeof Image === 'undefined') return;
  asked.add(src);
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
}

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [query]);
  return on;
}

export function useCoarsePointer(): boolean {
  return useMedia('(pointer: coarse)');
}

export function useReducedMotion(): boolean {
  return useMedia('(prefers-reduced-motion: reduce)');
}

/**
 * One tip or card at a time for the editor. `cardsAllowed` is the off switch
 * and a fine pointer together. Touch never shows a tip or a card by hover;
 * keyboard focus shows the tip only.
 */
export function useToolCards(cardsAllowed: boolean) {
  const [state, setState] = useState<HoverState>(null);
  const ctlRef = useRef<CardHover | null>(null);
  const anchors = useRef(new Map<string, HTMLElement>());
  const ctl = useCallback(() => {
    if (!ctlRef.current) ctlRef.current = new CardHover({ onChange: setState, onPreload: preloadDemo });
    return ctlRef.current;
  }, []);
  useEffect(() => {
    ctl().setCardsAllowed(cardsAllowed);
  }, [ctl, cardsAllowed]);
  useEffect(() => () => ctlRef.current?.destroy(), []);

  // Escape or any key closes it (section 3), and Escape stops there
  // (REV-L1): the same press closes neither the frame editor's dialog nor a
  // selection nor Magic fix's preview. The listener is added once, as the
  // editor mounts, so on the window's capture phase it comes before the
  // editor's own key listeners, which are added later, when their tool,
  // preview or panel opens; stopImmediatePropagation then keeps the key from
  // all of them.
  const heldRef = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const next = keyOnShown(e.key, e.repeat, !!ctlRef.current?.state, heldRef.current);
      heldRef.current = next.held;
      if (next.stop) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      if (next.close) ctl().dismiss();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ctl]);

  // A click anywhere or a scroll closes it (section 3).
  useEffect(() => {
    if (!state) return;
    const close = () => ctl().dismiss();
    const opts = { capture: true, passive: true } as const;
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('wheel', close, opts);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('wheel', close, opts);
    };
  }, [state, ctl]);

  /** Spread on the element around a button: the hover goes on it, since a
   *  disabled button gets no pointer events in some browsers. */
  const anchorProps = useCallback((id: CardId, card: boolean) => ({
    'data-card-anchor': id,
    ref: (el: HTMLElement | null) => {
      if (el) anchors.current.set(id, el);
      else anchors.current.delete(id);
    },
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType !== 'touch') ctl().enter(id, { card });
    },
    onPointerLeave: (e: PointerEvent) => {
      if (e.pointerType !== 'touch') ctl().leave(id);
    },
    onFocus: (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (typeof t.matches === 'function' && t.matches(':focus-visible')) ctl().focus(id);
    },
    onBlur: () => ctl().blur(id),
  }), [ctl]);

  const groupProps = useCallback(() => ({
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType !== 'touch') ctl().groupEnter();
    },
    onPointerLeave: (e: PointerEvent) => {
      if (e.pointerType !== 'touch') ctl().groupLeave();
    },
  }), [ctl]);

  /** The float's id while it is about this button, for aria-describedby. */
  const describedBy = useCallback((id: CardId, also?: string) => {
    const mine = state?.id === id ? TOOL_FLOAT_ID : undefined;
    const ids = [also, mine].filter(Boolean).join(' ');
    return ids || undefined;
  }, [state]);

  const anchorOf = useCallback((id: string) => anchors.current.get(id) ?? null, []);

  return { state, anchorProps, groupProps, describedBy, anchorOf };
}

export interface FloatInfo {
  /** The name tip: what the native title said ("Fill (G)"). */
  tip: string;
  name: string;
  keyName: string | null;
  line: string;
  /** While the button is greyed: when it becomes available. */
  greyed: string | null;
  /** A second line (the Pencil's Pixel-perfect note). */
  more?: string | null;
  demo: boolean;
  side: 'left' | 'right';
}

/**
 * The name tip, growing into the card in place after the hover holds. It
 * never takes the pointer or the focus.
 */
export function ToolCardFloat({ state, info, anchorOf }: { state: HoverState; info: FloatInfo | null; anchorOf: (id: string) => HTMLElement | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; arrow: number; side: 'left' | 'right' } | null>(null);
  const mode = state?.mode ?? null;
  const id = state?.id ?? null;

  useLayoutEffect(() => {
    const el = ref.current;
    const anchor = id ? anchorOf(id) : null;
    if (!el || !anchor || !info || !mode) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const box = info.side === 'left'
        ? (anchor.closest('[data-card-side]') as HTMLElement | null)?.getBoundingClientRect() ?? a
        : a;
      const anchorBox = info.side === 'left' ? { left: box.left, top: a.top, width: box.width, height: a.height } : { left: a.left, top: a.top, width: a.width, height: a.height };
      const p = placeFloat(anchorBox, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, info.side);
      setPos((old) => (old && old.left === p.left && old.top === p.top && old.arrow === p.arrow && old.side === p.side ? old : p));
    };
    place();
    const img = el.querySelector('img');
    img?.addEventListener('load', place);
    return () => img?.removeEventListener('load', place);
  }, [anchorOf, info, mode, id]);

  if (!state || !info || typeof document === 'undefined') return null;
  const card = mode === 'card';
  const style: CSSProperties = pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 };
  const arrowStyle: CSSProperties = pos
    ? pos.side === 'right'
      ? { left: -5, top: pos.arrow - 4 }
      : { right: -5, top: pos.arrow - 4 }
    : { display: 'none' };
  return createPortal(
    <div
      ref={ref}
      id={TOOL_FLOAT_ID}
      role="tooltip"
      data-tool-float={card ? 'card' : 'tip'}
      data-tool-float-for={state.id}
      style={style}
      className={`fixed z-[130] pointer-events-none select-none bg-bg-elevated border border-border-default shadow-xl font-mono ${card ? 'w-[240px] p-3 rounded-lg' : 'px-2 py-1 rounded'}`}
    >
      <span aria-hidden="true" style={arrowStyle} className={`absolute w-2 h-2 rotate-45 bg-bg-elevated border-border-default ${pos?.side === 'left' ? 'border-r border-t' : 'border-l border-b'}`} />
      {card ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-text-primary">{info.name}</span>
            {info.keyName && (
              <kbd className="shrink-0 px-1.5 py-0.5 rounded border border-border-subtle bg-bg-secondary text-[10px] leading-none text-text-secondary">{info.keyName}</kbd>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-snug text-text-secondary">{info.line}</p>
          {info.more && <p data-card-more="" className="mt-1 text-[11px] leading-snug text-text-secondary">{info.more}</p>}
          {/* Why the button is grey, apart from what it does (DESIGN 2026-12-15-018). */}
          {info.greyed && (
            <p className="mt-1 text-[11px] leading-snug text-text-secondary">{info.greyed}</p>
          )}
          {info.demo && (
            <div className="mt-2">
              <EditorToolDemo id={state.id as CardId} name={info.name} width={DEMO_W} mode="loop" load />
            </div>
          )}
          <p className="mt-2 text-[10px] text-text-muted">{CARD_FOOTER}</p>
        </>
      ) : (
        <span className="block text-[11px] leading-tight text-text-primary whitespace-nowrap">{info.tip}</span>
      )}
    </div>,
    document.body,
  );
}

/**
 * A demo: the frames of public/editor-demos/{id}.webp, side by side in one
 * lossless file, shown one at a time in a box with the canvas's border and
 * checkerboard, at 12 frames a second. `loop` plays on (the card); `twice`
 * plays twice and stops on the last frame, and a click or tap plays it twice
 * again (the panel). Under reduced motion it shows the last frame, and a
 * click plays it once. Nothing loads until `load`; until then, an empty box
 * of the same size.
 */
export function EditorToolDemo({ id, name, width, mode, load, onAskLoad }: {
  id: CardId;
  /** The tool's name, for the pressable box's own name ("Play Fill demo"). */
  name: string;
  width: number;
  mode: 'loop' | 'twice';
  load: boolean;
  /** The panel's box before anything loads: a press asks for the demo. */
  onAskLoad?: () => void;
}) {
  const src = demoSrc(id);
  const reduced = useReducedMotion();
  const imgRef = useRef<HTMLImageElement>(null);
  const animRef = useRef<Animation | null>(null);
  const [frames, setFrames] = useState(0);
  const [plays, setPlays] = useState(0);
  const scale = width / DEMO_W;
  const height = DEMO_H * scale;

  useEffect(() => {
    const img = imgRef.current;
    if (!img || frames < 1) return;
    animRef.current?.cancel();
    animRef.current = null;
    const end = -(frames - 1) * width;
    const still = () => { img.style.transform = `translateX(${end}px)`; };
    // Reduced motion: the last frame, unless a press asked for one play.
    if (reduced && plays === 0) {
      still();
      return;
    }
    img.style.transform = '';
    if (typeof img.animate !== 'function') {
      still();
      return;
    }
    const iterations = mode === 'loop' && !reduced ? Infinity : reduced ? 1 : 2;
    animRef.current = img.animate(
      [{ transform: 'translateX(0px)' }, { transform: `translateX(${end}px)` }],
      { duration: (frames * 1000) / DEMO_FPS, iterations, easing: `steps(${frames}, jump-none)`, fill: 'forwards' },
    );
    return () => {
      animRef.current?.cancel();
      animRef.current = null;
    };
  }, [frames, width, mode, reduced, plays]);

  if (!src) return null;
  const replay = () => {
    if (!load) {
      onAskLoad?.();
      return;
    }
    if (mode === 'twice' && frames > 0) setPlays((n) => n + 1);
  };
  const pressable = mode === 'twice';
  // The panel's and the sheets' box plays the demo when pressed, so it is a
  // button with its own name, by keyboard too (DESIGN 2026-12-15-018).
  return (
    <div
      data-demo={id}
      data-demo-frames={frames || undefined}
      role={pressable ? 'button' : undefined}
      tabIndex={pressable ? 0 : undefined}
      aria-label={pressable ? demoLabel(name) : undefined}
      onClick={pressable ? replay : undefined}
      onKeyDown={pressable ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          replay();
        }
      } : undefined}
      style={{ width: width + 2, height: height + 2, ...CHECKERBOARD_STYLE }}
      className={`relative overflow-hidden border border-border-subtle ${pressable ? 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber' : ''}`}
    >
      {load ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          src={src}
          alt=""
          decoding="async"
          draggable={false}
          onLoad={(e) => setFrames(demoFrames(e.currentTarget.naturalWidth))}
          style={{ height, width: frames > 0 ? frames * width : undefined, maxWidth: 'none', imageRendering: 'pixelated', visibility: frames > 0 ? 'visible' : 'hidden' }}
          className="absolute left-0 top-0"
        />
      ) : pressable ? (
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-text-muted">
          <Play size={18} />
        </span>
      ) : null}
    </div>
  );
}
