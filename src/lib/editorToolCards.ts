/**
 * The editor's tool cards (DESIGN's spec design/tickets/editor-tool-cards.md,
 * approved by HQ 2026-12-14-029): a fast name tip on every rail and IMAGE
 * button, a card with one line and a short demo after a longer hover, the
 * same line and demo in the panel under Tool, and an off switch remembered on
 * the device. The words, the timing, the placement and the storage live here
 * so they can be tested in node (scripts/editor-tool-cards-test.mjs); the
 * React side is src/components/sprites/EditorToolCards.tsx.
 */

import type { ToolId } from './editorToolbar';
import { DEMO_VERSIONS } from './editorDemoVersions';
import { MAGIC_FIX_HINT } from './magicFix';
import { PIXEL_PERFECT_HELP } from './pixelPerfect';

/** Every button that has words: the 9 tools, the rail's toggles, Undo and
 *  Redo, and the 6 IMAGE actions. */
export type CardId =
  | ToolId
  | 'mirror' | 'showleftover' | 'showoutline' | 'onion' | 'undo' | 'redo'
  | 'revert' | 'flip' | 'replace' | 'remap' | 'cleanleftover' | 'cleanoutline'
  | 'showoffpalette' | 'showmarks';

export interface CardWords {
  /** What the button does, in one plain line. */
  line: string;
  /** For a button that can be greyed out: when it becomes available. Shown
   *  after the line, only while the button is greyed. */
  greyed?: string;
  /** A second line, after the first: the Pencil's Pixel-perfect note, which
   *  left the side column (DESIGN 2026-12-29-174, 4). */
  more?: string;
}

const HAS_PIXELS = 'Available once the image has pixels.';

/** Magic fix keeps its approved hint word for word (DESIGN 2026-12-02-066),
 *  as a sentence. */
function sentence(s: string): string {
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

/** The 21 lines, as HQ approved them (DESIGN's table, section 6), with
 *  DESIGN's four rewords where the tool won (2026-12-15-018). */
export const CARD_WORDS: Readonly<Record<CardId, CardWords>> = {
  pencil: { line: 'Draws pixels in the current color. Set the brush size in its options.', more: PIXEL_PERFECT_HELP },
  eraser: { line: 'Erases pixels, leaving them see-through.' },
  eyedropper: { line: 'Picks a color from the image to draw with.' },
  fill: { line: 'Fills a connected area of one color with the current color.' },
  select: { line: 'Selects part of the image to move, flip, turn or delete.' },
  line: { line: 'Draws a straight line between two points.' },
  rect: { line: 'Draws a rectangle, as an outline or filled.' },
  erasearea: { line: 'Erases a patch of one color in one click, such as a leftover speck of background. Tolerance sets how close a color must be.' },
  magicfix: { line: sentence(MAGIC_FIX_HINT) },
  mirror: { line: 'Mirrors what you draw, erase or fill onto the other side.' },
  showleftover: { line: 'Marks leftover background pixels so you can see them.', greyed: HAS_PIXELS },
  showoutline: { line: 'Marks any white edge left around the art when a background was removed.', greyed: HAS_PIXELS },
  // "Show marks" on the rail (DESIGN design/editor-panel.md, pick 7); a draft line until DESIGN words it.
  showmarks: { line: 'Marks one thing on the canvas at a time: the white edge, leftover background, or colors outside the project palette.', greyed: HAS_PIXELS },
  onion: { line: 'Shows the frames before and after this one, faintly, to line up a motion.' },
  undo: { line: 'Takes back your last change.' },
  redo: { line: 'Puts back a change you took back.' },
  revert: { line: 'Puts the image back as it was when you opened it. You can undo this.', greyed: 'Available once you change something.' },
  flip: { line: 'Flips the image left to right, or the frame shown when frames are open.', greyed: HAS_PIXELS },
  replace: { line: 'Swaps one color for another, in the frames or selection you choose.', greyed: HAS_PIXELS },
  remap: { line: "Matches the image's colors to a palette you choose.", greyed: HAS_PIXELS },
  cleanleftover: { line: 'Removes stray background pixels left around the sprite.', greyed: HAS_PIXELS },
  cleanoutline: { line: 'Removes the white edge left around the art when a background was removed.', greyed: 'No white edge found, so there is nothing to clean.' },
  // Project palette, slice P4 (DESIGN's spec, section 3).
  showoffpalette: { line: 'Marks pixels whose colors are not in your project palette.' },
};

/** The line a button shows: its line, and while it is greyed, when it
 *  becomes available. */
export function cardLine(id: CardId, greyed = false): string {
  const w = CARD_WORDS[id];
  return greyed && w.greyed ? `${w.line} ${w.greyed}` : w.line;
}

/** The card's two parts: the line, and while the button is greyed, when it
 *  becomes available, on its own line (DESIGN 2026-12-15-018). */
export function cardParts(id: CardId, greyed = false): { line: string; greyed: string | null; more: string | null } {
  const w = CARD_WORDS[id];
  return { line: w.line, greyed: greyed && w.greyed ? w.greyed : null, more: w.more ?? null };
}

/** The name of the panel's demo box, which plays the demo when pressed. */
export function demoLabel(toolName: string): string {
  return `Play ${toolName} demo`;
}

export const CARD_FOOTER = 'Turn cards off under Tool.';
export const CARDS_SWITCH_LABEL = 'Show tool cards on hover';
export const IMAGE_LINES_LABEL = 'What do these do?';

/** Undo and Redo get the tip only (section 6). */
export function hasCard(id: CardId): boolean {
  return id !== 'undo' && id !== 'redo';
}

// ---- Timing (sections 2 and 3) ----
export const TIP_MS = 150;
export const CARD_MS = 700;
/** A neighbour's card, once one card has shown. */
export const NEXT_CARD_MS = 150;
/** How long the pointer may be out of the rail or the IMAGE group before the
 *  quick card and the quick tip end. */
export const WARM_MS = 500;
/** A demo starts loading after this long on its button. */
export const PRELOAD_MS = 200;

// ---- The demos (section 5) ----
export const DEMO_W = 192;
export const DEMO_H = 144;
export const DEMO_FPS = 12;
/** Every row of the table but Undo and Redo has a demo. */
export const DEMO_IDS: readonly CardId[] = [
  'pencil', 'eraser', 'eyedropper', 'fill', 'select', 'line', 'rect', 'erasearea', 'magicfix',
  'mirror', 'showleftover', 'showoutline', 'onion',
  'revert', 'flip', 'replace', 'remap', 'cleanleftover', 'cleanoutline',
];

/** A demo's address. Its ?v= is the first 8 hex digits of the file's sha256
 *  (HQ 2026-12-20-082), so a remade strip reaches browsers at once instead of
 *  after the 4 hours they may keep the old one. */
export function demoSrc(id: CardId): string | null {
  if (!DEMO_IDS.includes(id)) return null;
  const v = DEMO_VERSIONS[id];
  return v ? `/editor-demos/${id}.webp?v=${v}` : `/editor-demos/${id}.webp`;
}

/** A demo file holds its frames side by side, each DEMO_W wide. */
export function demoFrames(naturalWidth: number): number {
  return Math.max(1, Math.round(naturalWidth / DEMO_W));
}

/** The panel's demo width for the room it has: whole pixels only, 192, then
 *  96, never a fraction. */
export function demoScale(avail: number): number {
  return avail >= DEMO_W ? DEMO_W : DEMO_W / 2;
}

// ---- The off switch (section 7) ----
export const CARDS_KEY = 'sb-editor-cards';
/** Set once the IMAGE lines have started open on a touch device. */
export const IMAGE_LINES_KEY = 'sb-editor-image-lines';

type Getter = Pick<Storage, 'getItem'> | null | undefined;
type Setter = Pick<Storage, 'setItem'> | null | undefined;

/** On unless switched off on this device. Storage that fails leaves it on. */
export function readCardsOn(store: Getter): boolean {
  try {
    return store?.getItem(CARDS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeCardsOn(on: boolean, store: Setter): void {
  try {
    store?.setItem(CARDS_KEY, on ? '1' : '0');
  } catch {
    /* not kept: on for the session */
  }
}

/** Whether "What do these do?" should start open: the first time on a touch
 *  device only (section 4). Reads, changes nothing. */
export function imageLinesFirstOpen(coarse: boolean, store: Getter): boolean {
  if (!coarse) return false;
  try {
    return store?.getItem(IMAGE_LINES_KEY) !== '1';
  } catch {
    return false;
  }
}

/** Notes that the IMAGE lines have started open once on this device. */
export function markImageLinesSeen(store: Setter): void {
  try {
    store?.setItem(IMAGE_LINES_KEY, '1');
  } catch {
    /* not kept */
  }
}

/** "What do these do?" starts closed, and open the first time on a touch
 *  device: the read and the note together. */
export function imageLinesStartOpen(coarse: boolean, store: (Pick<Storage, 'getItem' | 'setItem'>) | null | undefined): boolean {
  const open = imageLinesFirstOpen(coarse, store);
  if (open) markImageLinesSeen(store);
  return open;
}

// ---- Placement (section 2) ----
export interface Box { left: number; top: number; width: number; height: number }
export interface Placed {
  left: number;
  top: number;
  /** The pointer's distance from the float's top: the button's middle. */
  arrow: number;
  side: 'left' | 'right';
}

/** The gap between a button and its tip: the 4 px pointer and 4 px of air. */
export const FLOAT_GAP = 8;
const EDGE = 8;

/**
 * Where a tip or card goes: beside its own button (right of a rail button,
 * left of an IMAGE button), centred on it, clamped to the viewport top and
 * bottom, and never over the button.
 */
export function placeFloat(anchor: Box, size: { width: number; height: number }, view: { width: number; height: number }, side: 'left' | 'right'): Placed {
  const mid = anchor.top + anchor.height / 2;
  const maxTop = Math.max(EDGE, view.height - EDGE - size.height);
  const top = Math.round(Math.min(Math.max(mid - size.height / 2, EDGE), maxTop));
  const left = side === 'right' ? anchor.left + anchor.width + FLOAT_GAP : anchor.left - FLOAT_GAP - size.width;
  const arrow = Math.round(Math.min(Math.max(mid - top, 6), size.height - 6));
  return { left: Math.round(left), top, arrow, side };
}

// ---- Hover and focus (sections 2 and 3) ----
export type HoverState = { id: string; mode: 'tip' | 'card' } | null;

/**
 * What a key does while a tip or card shows (section 3, and REV-L1 from REV
 * 2026-12-15-053). Escape closes it and stops there, so the same press
 * closes neither the frame editor's dialog nor a selection nor Magic fix's
 * preview. Any other key closes it and goes on to do its own work. An Escape
 * held down after it closed one keeps stopping as it repeats (`held`), until
 * a new key is pressed.
 */
export function keyOnShown(key: string, repeat: boolean, shown: boolean, held: boolean): { stop: boolean; close: boolean; held: boolean } {
  if (key === 'Escape' && (shown || (repeat && held))) return { stop: true, close: shown, held: true };
  return { stop: false, close: shown, held: false };
}

interface Timers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/**
 * One tip or card at a time. The tip comes after TIP_MS of hover or keyboard
 * focus, the card after CARD_MS of hover. Once a card has shown, a
 * neighbour's card comes after NEXT_CARD_MS; while a tip or card shows, the
 * next button's tip comes at once. Both last until the pointer has been out
 * of the group for WARM_MS. A demo starts loading after PRELOAD_MS of hover.
 * Leaving the button closes it; Escape, a click, a key or a scroll closes it
 * until the pointer comes back. Focus never opens the card.
 */
export class CardHover {
  state: HoverState = null;
  private cardsAllowed = false;
  private warmTip = false;
  private warmCard = false;
  private pending: unknown[] = [];
  private warmTimer: unknown = null;
  private current: { id: string; card: boolean; how: 'hover' | 'focus' } | null = null;
  private readonly timers: Timers;
  private readonly onChange: (s: HoverState) => void;
  private readonly onPreload?: (id: string) => void;

  constructor(opts: { onChange: (s: HoverState) => void; onPreload?: (id: string) => void; timers?: Timers }) {
    this.onChange = opts.onChange;
    this.onPreload = opts.onPreload;
    this.timers = opts.timers ?? realTimers;
  }

  private emit(next: HoverState) {
    const same = next === this.state || (!!next && !!this.state && next.id === this.state.id && next.mode === this.state.mode);
    this.state = next;
    if (next) {
      this.warmTip = true;
      if (next.mode === 'card') this.warmCard = true;
    }
    if (!same) this.onChange(next);
  }

  private clearPending() {
    for (const h of this.pending) this.timers.clear(h);
    this.pending = [];
  }

  private later(fn: () => void, ms: number) {
    this.pending.push(this.timers.set(fn, ms));
  }

  setCardsAllowed(on: boolean) {
    this.cardsAllowed = on;
    if (!on) {
      if (this.state?.mode === 'card') this.emit({ id: this.state.id, mode: 'tip' });
      this.warmCard = false;
    }
  }

  /** The pointer came into the rail or the IMAGE group. */
  groupEnter() {
    if (this.warmTimer !== null) {
      this.timers.clear(this.warmTimer);
      this.warmTimer = null;
    }
  }

  /** The pointer left the rail or the IMAGE group. */
  groupLeave() {
    if (this.warmTimer !== null) this.timers.clear(this.warmTimer);
    this.warmTimer = this.timers.set(() => {
      this.warmTimer = null;
      this.warmTip = false;
      this.warmCard = false;
    }, WARM_MS);
  }

  enter(id: string, opts: { card: boolean }) {
    this.clearPending();
    this.current = { id, card: opts.card, how: 'hover' };
    const showTip = () => this.emit({ id, mode: 'tip' });
    if (this.warmTip) showTip();
    else this.later(showTip, TIP_MS);
    if (!this.cardsAllowed || !opts.card) return;
    const quick = this.warmCard;
    if (quick) this.onPreload?.(id);
    else this.later(() => this.onPreload?.(id), PRELOAD_MS);
    this.later(() => {
      if (this.cardsAllowed && this.current?.id === id && this.current.how === 'hover') this.emit({ id, mode: 'card' });
    }, quick ? NEXT_CARD_MS : CARD_MS);
  }

  leave(id: string) {
    if (this.current?.id !== id) return;
    this.clearPending();
    this.current = null;
    this.emit(null);
  }

  focus(id: string) {
    this.clearPending();
    this.current = { id, card: false, how: 'focus' };
    const showTip = () => this.emit({ id, mode: 'tip' });
    if (this.warmTip && this.state) showTip();
    else this.later(showTip, TIP_MS);
  }

  blur(id: string) {
    if (this.current?.id !== id || this.current.how !== 'focus') {
      if (this.state?.id === id && this.current?.how !== 'hover') this.emit(null);
      return;
    }
    this.clearPending();
    this.current = null;
    this.emit(null);
  }

  /** Escape, a click, a key or a scroll: closed until the pointer comes back. */
  dismiss() {
    this.clearPending();
    this.current = null;
    this.emit(null);
  }

  destroy() {
    this.clearPending();
    if (this.warmTimer !== null) this.timers.clear(this.warmTimer);
    this.warmTimer = null;
  }
}
