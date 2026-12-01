'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useSpriteStore, type PendingReward } from '@/stores/spriteStore';
import {
  AUTO_DISMISS_MS,
  RECEIPT_EDITOR_CANVAS,
  RECEIPT_EDITOR_HEADER,
  RECEIPT_GAP_PX,
  RECEIPT_OBSTACLES,
  receiptPlace,
  receiptWords,
  type PlaceBox,
  type ReceiptPlace,
} from '@/lib/rewardReceipt';
import FlameIcon from './FlameIcon';

type ReceiptReward = Extract<PendingReward, { type: 'daily_login' | 'streak_bonus' }>;

/** How often the place is measured again while the receipt shows: a bar can
 *  appear or change height under it (Start blank on the editor, say). */
const REMEASURE_MS = 250;

function boxOf(selector: string): PlaceBox | null {
  const el = document.querySelector<HTMLElement>(selector);
  return el ? el.getBoundingClientRect() : null;
}

function measurePlace(): ReceiptPlace {
  const bottoms = [...document.querySelectorAll<HTMLElement>(RECEIPT_OBSTACLES)].map((el) => el.getBoundingClientRect());
  return receiptPlace({ width: window.innerWidth, height: window.innerHeight }, bottoms, boxOf(RECEIPT_EDITOR_CANVAS), boxOf(RECEIPT_EDITOR_HEADER));
}

const DEFAULT_PLACE: ReceiptPlace = { left: RECEIPT_GAP_PX, right: RECEIPT_GAP_PX, lgRight: RECEIPT_GAP_PX * 2, bottom: RECEIPT_GAP_PX, top: null };

function samePlace(a: ReceiptPlace, b: ReceiptPlace): boolean {
  return a.left === b.left && a.right === b.right && a.lgRight === b.lgRight && a.bottom === b.bottom && a.top === b.top;
}

/**
 * The daily login and the streak bonus as a receipt (SB-10): it never takes
 * focus and has no backdrop, so drawing, typing and clicks go on underneath.
 * A polite status, said once; 5 s, paused while the pointer is over it or
 * focus is inside it; a Dismiss. Top right from 1024 px; below that, a
 * bar above the bottom edge, clear of the Generate bar and the editor's
 * phone tool bar, zoom controls and frame strip. On the editor it keeps to
 * the canvas column, below the editor's own top bar (receiptPlace).
 */
export default function RewardReceipt({ reward, onDone }: { reward: ReceiptReward; onDone: () => void }) {
  const balance = useSpriteStore((s) => s.tokenBalance);
  const words = receiptWords(reward, balance);
  const [spoken, setSpoken] = useState('');
  const [paused, setPaused] = useState(false);
  const [place, setPlace] = useState<ReceiptPlace>(DEFAULT_PLACE);
  const left = useRef(AUTO_DISMISS_MS);
  const boxRef = useRef<HTMLDivElement>(null);

  // Said once: the words go into the live region just after it appears.
  useEffect(() => {
    const t = setTimeout(() => setSpoken(words.spoken), 100);
    return () => clearTimeout(t);
  }, [words.spoken]);

  useEffect(() => {
    const measure = () => {
      const next = measurePlace();
      setPlace((prev) => (samePlace(prev, next) ? prev : next));
    };
    measure();
    const timer = setInterval(measure, REMEASURE_MS);
    window.addEventListener('resize', measure);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, []);

  // The 5 s run only while nothing holds it.
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const t = setTimeout(onDone, left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(0, left.current - (Date.now() - started));
    };
  }, [paused, onDone]);

  const hold = useCallback(() => setPaused(true), []);
  const release = useCallback(() => {
    if (boxRef.current?.contains(document.activeElement) || boxRef.current?.matches(':hover')) return;
    setPaused(false);
  }, []);

  return (
    <div
      ref={boxRef}
      role="status"
      aria-live="polite"
      onMouseEnter={hold}
      onMouseLeave={release}
      onFocus={hold}
      onBlur={() => setTimeout(release, 0)}
      style={{
        ['--receipt-left' as string]: `${place.left}px`,
        ['--receipt-right' as string]: `${place.right}px`,
        ['--receipt-lg-right' as string]: `${place.lgRight}px`,
        ['--receipt-bottom' as string]: `${place.bottom}px`,
        ...(place.top === null ? {} : { ['--receipt-top' as string]: `${place.top}px` }),
      }}
      className="fixed z-[90] left-[var(--receipt-left)] right-[var(--receipt-right)] bottom-[var(--receipt-bottom)] lg:left-auto lg:bottom-auto lg:top-[var(--receipt-top,calc(var(--header-height)+1rem))] lg:right-[var(--receipt-lg-right)] lg:w-80
        flex items-start gap-3 rounded-xl border border-border-default bg-bg-surface px-4 py-3 shadow-xl
        motion-safe:animate-[rewardReceiptIn_220ms_ease-out]"
    >
      <span className="sr-only">{spoken}</span>
      <span aria-hidden="true" className="mt-0.5 shrink-0"><FlameIcon size={18} /></span>
      <div aria-hidden="true" className="flex-1 min-w-0 text-xs font-mono leading-relaxed text-pretty">
        <p className="text-text-primary"><strong className="font-semibold text-accent-amber">{words.bold}</strong>{words.rest}</p>
        <p className="text-text-secondary">{words.line2}</p>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDone}
        className="-mr-1 -mt-1 shrink-0 w-8 h-8 pointer-coarse:w-11 pointer-coarse:h-11 inline-flex items-center justify-center rounded text-text-muted hover:text-text-primary hover:bg-bg-hover cursor-pointer"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
