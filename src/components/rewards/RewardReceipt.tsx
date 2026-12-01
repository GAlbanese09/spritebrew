'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useSpriteStore, type PendingReward } from '@/stores/spriteStore';
import { AUTO_DISMISS_MS, RECEIPT_GAP_PX, RECEIPT_OBSTACLES, receiptBottom, receiptWords } from '@/lib/rewardReceipt';
import FlameIcon from './FlameIcon';

type ReceiptReward = Extract<PendingReward, { type: 'daily_login' | 'streak_bonus' }>;

/** How often the place is measured again while the receipt shows: a bar can
 *  appear or change height under it (Start blank on the editor, say). */
const REMEASURE_MS = 250;

function measureBottom(): number {
  const boxes = [...document.querySelectorAll<HTMLElement>(RECEIPT_OBSTACLES)].map((el) => el.getBoundingClientRect());
  return receiptBottom(boxes, window.innerHeight);
}

/**
 * The daily login and the streak bonus as a receipt (SB-10): it never takes
 * focus and has no backdrop, so drawing, typing and clicks go on underneath.
 * A polite status, said once; 5 s, paused while the pointer is over it or
 * focus is inside it; a Dismiss. Top right from 1024 px; below that, a
 * full-width bar above the bottom edge, clear of the Generate bar and the
 * editor's phone tool bar and zoom controls.
 */
export default function RewardReceipt({ reward, onDone }: { reward: ReceiptReward; onDone: () => void }) {
  const balance = useSpriteStore((s) => s.tokenBalance);
  const words = receiptWords(reward, balance);
  const [spoken, setSpoken] = useState('');
  const [paused, setPaused] = useState(false);
  const [bottom, setBottom] = useState(RECEIPT_GAP_PX);
  const left = useRef(AUTO_DISMISS_MS);
  const boxRef = useRef<HTMLDivElement>(null);

  // Said once: the words go into the live region just after it appears.
  useEffect(() => {
    const t = setTimeout(() => setSpoken(words.spoken), 100);
    return () => clearTimeout(t);
  }, [words.spoken]);

  useEffect(() => {
    const place = () => setBottom(measureBottom());
    place();
    const timer = setInterval(place, REMEASURE_MS);
    window.addEventListener('resize', place);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', place);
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
      style={{ ['--receipt-bottom' as string]: `${bottom}px` }}
      className="fixed z-[90] inset-x-3 bottom-[var(--receipt-bottom)] lg:inset-x-auto lg:bottom-auto lg:top-[calc(var(--header-height)+1rem)] lg:right-6 lg:w-80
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
