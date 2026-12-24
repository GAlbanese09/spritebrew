'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { useSpriteStore, type PendingReward } from '@/stores/spriteStore';
import CoinIcon from './CoinIcon';
import RewardReceipt from './RewardReceipt';
import { AUTO_DISMISS_MS, isReceiptReward } from '@/lib/rewardReceipt';
import {
  FIRST_FIELD_ID,
  FIRST_SPRITE_LABEL,
  GENERATE_PATH,
  MAYBE_LATER_LABEL,
  WELCOME_HEADING,
  arrivalFocus,
  trapStep,
  welcomeBody,
} from '@/lib/firstVisit';
import FlameIcon from './FlameIcon';

// The first visit leads to Generate (DESIGN design/first-visit.md; HQ
// 2026-12-24-104). AppShell draws / and the app in different branches, so
// this window can unmount on the way to /generate: what is left to do there
// lives at module level, for the window that mounts next.
/** While the main button takes the person to /generate, the queue waits
 *  on the page they left (heldFrom) and goes on at the next page. */
let heldFor: string | null = null;
let heldFrom: string | null = null;
/** Put focus in /generate's first field on arrival. */
let focusOnArrival = false;

/** The page's main heading, focusable for a moment. */
function focusHeading(): void {
  const h = document.querySelector<HTMLElement>('main h1') ?? document.querySelector<HTMLElement>('h1');
  if (!h) return;
  if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
  h.focus();
}

/** Focus /generate's first field, in view, or its heading when another tab
 *  is open; checked every 100 ms for up to FIRST_FIELD_WAIT_MS (arrivalFocus),
 *  then given up quietly. Returns its cancel. */
function focusFirstField(): () => void {
  const started = Date.now();
  let timer: ReturnType<typeof setInterval> | null = null;
  const attempt = (): boolean => {
    const field = document.getElementById(FIRST_FIELD_ID);
    const next = arrivalFocus({ hasField: !!field, hasTabs: !!document.querySelector('[role="tablist"]'), waitedMs: Date.now() - started });
    if (next === 'field' && field) {
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: 'center' });
    } else if (next === 'heading') {
      focusHeading();
    }
    return next !== 'wait';
  };
  if (!attempt()) {
    timer = setInterval(() => {
      if (attempt() && timer) {
        clearInterval(timer);
        timer = null;
      }
    }, 100);
  }
  return () => {
    if (timer) clearInterval(timer);
  };
}

/** Whether the person asked for less motion. */
const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';
function useReducedMotion(): boolean {
  // Read at first render: the window only draws once a reward is queued,
  // after hydration, so there is no server markup to disagree with.
  const [reduce, setReduce] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(REDUCE_QUERY).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(REDUCE_QUERY);
    const on = () => setReduce(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduce;
}

/**
 * Mounted globally in AppShell. Watches the pendingRewards queue and shows
 * one modal at a time, advancing through the queue as each is dismissed.
 *
 * Tonight: clean baseline animation (S16 Part 2 will polish further).
 */
export default function RewardModal() {
  const pendingRewards = useSpriteStore((s) => s.pendingRewards);
  const dequeueReward = useSpriteStore((s) => s.dequeueReward);
  const [current, setCurrent] = useState<PendingReward | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const bodyId = useId();
  const mainRef = useRef<HTMLButtonElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const signup = current?.type === 'signup';

  // At the next page after the main button: the queue goes on (a daily
  // receipt waits for it), and on /generate focus goes to its first field.
  useEffect(() => {
    const arrived = heldFrom !== null && pathname !== heldFrom;
    if (arrived) {
      heldFor = null;
      heldFrom = null;
    }
    if (!focusOnArrival) return;
    if (pathname !== GENERATE_PATH) {
      if (arrived) focusOnArrival = false;
      return;
    }
    focusOnArrival = false;
    return focusFirstField();
  }, [pathname]);

  // When the queue has work and nothing is showing, pull the next reward.
  useEffect(() => {
    if (heldFor !== null && pathname !== heldFor && pathname === heldFrom) return;
    if (!current && pendingRewards.length > 0) {
      const next = dequeueReward();
      if (next) setCurrent(next);
    }
  }, [pendingRewards, current, dequeueReward, pathname]);

  // Auto-dismiss timer. Resets per reward. A receipt runs its own, which
  // pauses under the pointer and focus (SB-10). The sign-up window stays
  // until the person acts (first-visit.md section 1).
  useEffect(() => {
    if (!current || isReceiptReward(current)) return;
    if (current.type === 'signup') return;
    const t = setTimeout(() => setCurrent(null), AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [current]);

  // The sign-up window holds focus: it starts on the main button, the page
  // beside it is inert (aria-hidden where inert is missing), and focus goes
  // back where it was when it closes.
  useEffect(() => {
    if (!signup) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const host = document.getElementById('reward-modal-host');
    const hasInert = 'inert' in HTMLElement.prototype;
    const attr = hasInert ? 'inert' : 'aria-hidden';
    const quieted: Element[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el === host || el.hasAttribute(attr)) continue;
      if (hasInert) el.setAttribute('inert', '');
      else el.setAttribute('aria-hidden', 'true');
      quieted.push(el);
    }
    mainRef.current?.focus();
    return () => {
      for (const el of quieted) el.removeAttribute(attr);
    };
  }, [signup, current]);

  const done = useCallback(() => setCurrent(null), []);

  /** "Maybe later", Escape and the backdrop: close, and focus back where it was. */
  const later = useCallback(() => {
    const opener = openerRef.current;
    setCurrent(null);
    requestAnimationFrame(() => {
      if (opener && opener.isConnected && opener !== document.body) opener.focus();
      else focusHeading();
    });
  }, []);

  /** "Make your first sprite": on /generate, close and put focus in the
   *  field; elsewhere, close and go there, the queue waiting for the page. */
  const firstSprite = useCallback(() => {
    setCurrent(null);
    if (pathname === GENERATE_PATH) {
      requestAnimationFrame(() => {
        const field = document.getElementById(FIRST_FIELD_ID);
        if (field) {
          field.focus({ preventScroll: true });
          field.scrollIntoView({ block: 'center' });
        } else {
          focusHeading();
        }
      });
      return;
    }
    heldFor = GENERATE_PATH;
    heldFrom = pathname;
    focusOnArrival = true;
    router.push(GENERATE_PATH);
  }, [pathname, router]);

  // Escape closes it; Tab and Shift+Tab stay between its two buttons.
  useEffect(() => {
    if (!signup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        later();
        return;
      }
      if (e.key !== 'Tab') return;
      const order = [mainRef.current, laterRef.current].filter((b): b is HTMLButtonElement => !!b);
      if (order.length === 0) return;
      e.preventDefault();
      const at = order.indexOf(document.activeElement as HTMLButtonElement);
      order[trapStep(at, order.length, e.shiftKey)]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [signup, later]);

  if (!current) return null;

  // The daily login and the streak bonus are a receipt, not a dialog (SB-10).
  if (current.type === 'daily_login' || current.type === 'streak_bonus') {
    return <RewardReceipt key={current.id} reward={current} onDone={done} />;
  }

  const copy = getRewardCopy(current);
  const handleDismiss = () => setCurrent(null);
  // The sign-up window's pop-in and glow stop under prefers-reduced-motion.
  const still = signup && reduceMotion;

  const dialog = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reward-modal-title"
      aria-describedby={signup ? bodyId : undefined}
      className="fixed inset-0 z-[100] flex items-center justify-center"
      style={{
        backgroundColor: 'rgba(20, 12, 4, 0.6)',
        animation: still ? undefined : 'rewardBackdropFadeIn 220ms ease-out',
      }}
      onClick={signup ? later : handleDismiss}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-sm w-[90%] rounded-xl border-2 border-accent-amber bg-bg-surface px-6 py-7 text-center shadow-2xl"
        style={{
          animation: still ? undefined : 'rewardCardPopIn 380ms cubic-bezier(0.34, 1.56, 0.64, 1)',
          boxShadow: '0 0 40px rgba(212, 135, 28, 0.35), 0 8px 32px rgba(0, 0, 0, 0.6)',
        }}
      >
        {/* Coin */}
        <div
          className="mx-auto mb-4 flex items-center justify-center"
          style={{ animation: still ? undefined : 'rewardCoinBounce 700ms cubic-bezier(0.34, 1.56, 0.64, 1)' }}
        >
          <CoinIcon size={72} />
        </div>

        {/* +amount */}
        <p
          id="reward-modal-title"
          className="font-display text-accent-amber leading-tight mb-3"
          style={{
            fontSize: '22px',
            animation: still ? undefined : 'rewardAmountGlow 1.6s ease-in-out infinite',
          }}
        >
          +{current.amount}
        </p>

        {signup ? (
          <>
            <h2 className="text-sm font-mono font-semibold text-text-primary mb-2">{WELCOME_HEADING}</h2>
            <p id={bodyId} className="text-xs font-mono text-text-secondary leading-relaxed mb-5">
              {welcomeBody(current.amount)}
            </p>
            <div className="flex flex-col items-center gap-1">
              <button
                ref={mainRef}
                type="button"
                onClick={firstSprite}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-md pointer-coarse:min-h-11
                  bg-accent-amber text-bg-primary text-xs font-mono font-semibold
                  hover:bg-accent-amber-strong cursor-pointer transition-colors
                  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
              >
                {FIRST_SPRITE_LABEL} →
              </button>
              <button
                ref={laterRef}
                type="button"
                onClick={later}
                className="inline-flex items-center justify-center px-3 min-h-8 pointer-coarse:min-h-11 rounded-md
                  text-xs font-mono text-text-muted hover:text-text-primary cursor-pointer transition-colors
                  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
              >
                {MAYBE_LATER_LABEL}
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Headline + sub */}
            <h2 className="text-sm font-mono font-semibold text-text-primary mb-2">
              {copy.headline}
            </h2>
            <p className="text-xs font-mono text-text-secondary leading-relaxed mb-5 flex items-center justify-center gap-1.5 flex-wrap">
              {copy.beforeFlame && <span>{copy.beforeFlame}</span>}
              {copy.flame && <FlameIcon size={14} />}
              {copy.afterFlame && <span>{copy.afterFlame}</span>}
              {!copy.flame && copy.body && <span>{copy.body}</span>}
            </p>

            <button
              type="button"
              onClick={handleDismiss}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-md
                bg-accent-amber text-bg-primary text-xs font-mono font-semibold
                hover:bg-accent-amber-strong cursor-pointer transition-colors"
            >
              Awesome, let me brew →
            </button>
          </>
        )}
      </div>
    </div>
  );

  // The sign-up window sits in its own host under <body>, so everything
  // beside it can be made inert while it shows.
  return signup ? createPortal(<div id="reward-modal-host">{dialog}</div>, document.body) : dialog;
}

interface RewardCopy {
  headline: string;
  body?: string;
  flame?: boolean;
  beforeFlame?: string;
  afterFlame?: string;
}

function getRewardCopy(r: PendingReward): RewardCopy {
  switch (r.type) {
    case 'signup':
      // The window draws these itself (WELCOME_HEADING, welcomeBody).
      return {
        headline: WELCOME_HEADING,
        body: welcomeBody(r.amount),
      };
    case 'early_adopter':
      return {
        headline: 'Early Adopter Bonus',
        body: `Thanks for sticking around. ${r.amount} tokens, on the house.`,
      };
    case 'email_list':
      return {
        headline: 'Newsletter signup confirmed!',
        body: `+${r.amount} tokens. Updates inbound. We don't spam. 📬`,
      };
    case 'daily_login':
      return {
        headline: `Day ${r.streakDay} of your streak!`,
        flame: true,
        beforeFlame: `+${r.amount} tokens.`,
        afterFlame: `Come back tomorrow to keep it alive.`,
      };
    case 'streak_bonus':
      return {
        headline: `${r.streakDay}-DAY STREAK!`,
        flame: true,
        beforeFlame: 'Bonus',
        afterFlame: `+${r.amount} tokens.`,
      };
  }
}
