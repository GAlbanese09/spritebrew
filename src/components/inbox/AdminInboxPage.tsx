'use client';

/**
 * The support inbox's admin page, /admin/inbox (specs/support-inbox.md
 * draft 9, 4.3, 4.13; DESIGN screens.md sections 2 to 5). The server
 * decides what each role sees, whatever is clicked; this page only shows it.
 *
 * - The owner gets everything only after the person-only step, Clerk's
 *   re-verification. The page asks with "Confirm it's you" when it opens,
 *   and again when the step has lapsed; a click then opens Clerk's own
 *   dialog and retries the call. Data already on screen is cleared when the
 *   step lapses.
 * - The reader sees "Reader" at the top of every view, masked text, and no
 *   account id, email, or held thread.
 * - Anyone else: the list call answers 403 and the page hides itself.
 * - The email lives only in this page's memory and hides after 60 seconds,
 *   on leaving the thread, or when the tab is hidden.
 * - A 30-second refresh while visible, which writes no log row while an
 *   open in the last 10 minutes covers it, and never moves focus or scroll.
 *   Nothing is stored on the device.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Show, SignInButton, useAuth, useReverification } from '@clerk/react';
import { kindLabel } from '@/lib/support/text';
import { uprightUrl } from '@/lib/support/upright';
import { counterText, newClientKey, overLimit, sendErrorLine, shortIdLabel, type GetToken } from '@/lib/support/client';
import {
  ADMIN_HEADING,
  BLOCK_ASK,
  CARD_NOTE,
  CARD_TITLE,
  FAILED_LINE,
  HELD_TAIL,
  LIST_LABEL,
  NEWER_LINE,
  NOT_AVAILABLE,
  READER_BAR,
  READER_LABEL,
  REMOVE_ASK,
  HELD_REMOVE_LINE,
  HOLD_ASK,
  HOLD_GONE_LINE,
  HOLD_UNCHECKED_LINE,
  ownerImageState,
  IMAGE_HIDE,
  IMAGE_EXPORT,
  IMAGE_HELD,
  IMAGE_HOLD,
  IMAGE_LIFT,
  IMAGE_REMOVED,
  IMAGE_REMOVED_KEPT,
  IMAGE_VIEW,
  LIFT_ASK,
  READER_IMAGE_LINE,
  adminFile,
  imagePlaceholder,
  REPLY_HINT,
  STEP_BUTTON,
  STEP_TEXT,
  STEP_TITLE,
  UNBLOCK_ADDRESS_LABEL,
  UNBLOCK_ADDRESS_TITLE,
  adminAuthor,
  adminChip,
  adminFetch,
  adminUrls,
  balanceLabel,
  heldLine,
  heldNote,
  hidesIn,
  isOk,
  isStepHint,
  listHeader,
  sweepLines,
  planLabel,
  postJson,
  replyLabel,
  rowLine,
  rowName,
  sendLabel,
  sentFromLabel,
  statusLabel,
  warningLines,
  whenLine,
  type AdminBody,
  type AdminChip,
  type AdminListData,
  type AdminThreadData,
  type CardData,
} from '@/lib/support/adminClient';

const REFRESH_MS = 30_000;
const EMAIL_SHOWN_S = 60;
const NARROW_QUERY = '(max-width: 767.98px)';
const BUTTON =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-border-default bg-bg-elevated px-3 text-sm font-mono text-text-primary hover:bg-bg-hover disabled:opacity-40 md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer';
const PRIMARY =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-accent-amber px-4 text-sm font-mono font-semibold text-bg-primary hover:bg-accent-amber-strong disabled:opacity-40 md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer';
const DANGER =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-red-400/50 px-3 text-sm font-mono text-red-300 hover:bg-red-500/10 disabled:opacity-40 md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer';

type Gate = 'loading' | 'step' | 'hidden' | 'open' | 'failed';
type Dialog = { kind: 'block' } | { kind: 'remove'; messageId: string } | { kind: 'hold'; imageId: string } | { kind: 'lift'; imageId: string };

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

const chipClass: Record<AdminChip, string> = {
  Waiting: 'border-accent-amber/60 text-accent-amber',
  Answered: 'border-accent-teal/60 text-accent-teal',
  Closed: 'border-border-strong text-text-muted',
  Held: 'border-red-400/60 text-red-300',
};

function Chip({ label }: { label: AdminChip }) {
  return <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-mono ${chipClass[label]}`}>{label}</span>;
}

export default function AdminInboxPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <Show when="signed-out">
        <h1 className="mb-4 text-lg font-display text-accent-amber">{ADMIN_HEADING}</h1>
        <SignInButton mode="modal">
          <button type="button" className={PRIMARY}>
            Sign in
          </button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <AdminInbox />
      </Show>
    </div>
  );
}

function AdminInbox() {
  const { userId, getToken } = useAuth();
  const narrow = useNarrow();

  // The account everything below belongs to; an answer for another is dropped.
  const accountRef = useRef<string | null | undefined>(userId);
  useLayoutEffect(() => {
    accountRef.current = userId;
  }, [userId]);

  // After the server asked for the step, the next call takes a fresh token,
  // which carries the new factor ages.
  const stepAsked = useRef(false);
  const fetchBody = useCallback(
    async (url: string, init?: RequestInit): Promise<AdminBody> => {
      const fresh = stepAsked.current;
      stepAsked.current = false;
      const token: GetToken = (o) => getToken(fresh || o?.fresh ? { skipCache: true } : undefined);
      const body = await adminFetch(token, url, init);
      if (isStepHint(body)) stepAsked.current = true;
      return body;
    },
    [getToken]
  );
  // A call a click made: when the step is due, Clerk's dialog opens and the
  // call runs again once it is passed. A cancelled dialog reads as "step".
  const withStep = useReverification(fetchBody);
  // A file the owner asked for (View, Export for report), behind the same step.
  const fetchFile = useCallback(
    async (url: string): Promise<{ blob: Blob } | AdminBody> => {
      const fresh = stepAsked.current;
      stepAsked.current = false;
      const token: GetToken = (o) => getToken(fresh || o?.fresh ? { skipCache: true } : undefined);
      const r = await adminFile(token, url);
      if (!('blob' in r) && isStepHint(r)) stepAsked.current = true;
      return r;
    },
    [getToken]
  );
  const fileWithStep = useReverification(fetchFile);
  const act = useCallback(
    async (url: string, init?: RequestInit): Promise<AdminBody> => {
      try {
        return await withStep(url, init);
      } catch {
        return { httpStatus: 403, error: 'step' };
      }
    },
    [withStep]
  );

  const [owner, setOwner] = useState<string | null | undefined>(userId);
  const [gate, setGate] = useState<Gate>('loading');
  const [list, setList] = useState<AdminListData | null>(null);
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'thread'; shortId: string }>({ kind: 'list' });
  const [opened, setOpened] = useState<AdminThreadData | null>(null);
  const [threadError, setThreadError] = useState(false);
  const [card, setCard] = useState<CardData | null>(null);
  const [email, setEmail] = useState<{ address: string | null; left: number } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // The one screenshot on show: an object URL, released on Close and when
  // the thread closes (4.11).
  const [shown, setShown] = useState<{ imageId: string; url: string } | null>(null);
  const openShort = opened?.thread.shortId ?? null;
  useEffect(() => {
    return () => setShown(null);
  }, [openShort]);
  useEffect(() => {
    if (!shown) return;
    return () => URL.revokeObjectURL(shown.url);
  }, [shown]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [announce, setAnnounce] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusOnOpen = useRef<string | null>(null);
  const openRef = useRef<string | null>(null);
  const showEmailRef = useRef<HTMLButtonElement>(null);
  const emailRef = useRef<HTMLSpanElement>(null);
  const dialogOpener = useRef<HTMLElement | null>(null);
  // A thread named in the address (?t=, the email's link), opened once the
  // list is in.
  const pending = useRef<string | null>(null);

  const say = useCallback((words: string) => {
    setAnnounce('');
    setTimeout(() => setAnnounce(words), 60);
  }, []);

  const clearAll = useCallback(() => {
    setList(null);
    setOpened(null);
    setCard(null);
    setEmail(null);
    setDialog(null);
    setActionError(null);
    setThreadError(false);
  }, []);

  // A change of account empties the page at once.
  if (owner !== userId) {
    setOwner(userId);
    setGate('loading');
    setList(null);
    setOpened(null);
    setCard(null);
    setEmail(null);
    setDialog(null);
    setView({ kind: 'list' });
  }

  /** What every answer is checked for first: the step lapsed, or the page
   *  is not this account's. True when the answer may be used. */
  const usable = useCallback(
    (body: AdminBody, account: string | null | undefined): boolean => {
      if (accountRef.current !== account) return false;
      if (isStepHint(body) || body.error === 'step') {
        clearAll();
        setGate('step');
        return false;
      }
      if (body.httpStatus === 403 && body.error === 'forbidden') {
        clearAll();
        setGate('hidden');
        return false;
      }
      return true;
    },
    [clearAll]
  );
  const applyFor = useCallback(
    (account: string | null | undefined, body: AdminBody, apply: () => void) => {
      if (usable(body, account)) apply();
    },
    [usable]
  );

  const loadList = useCallback(
    async (how: 'open' | 'refresh' | 'click') => {
      const account = accountRef.current;
      if (!account) return;
      const url = adminUrls.list(how === 'refresh');
      const body = how === 'click' ? await act(url) : await fetchBody(url);
      applyFor(account, body, () => {
        setNow(Date.now());
        if (isOk(body) && Array.isArray(body.threads)) {
          setList(body as unknown as AdminListData);
          setGate('open');
        } else if (how !== 'refresh') setGate((g) => (g === 'open' ? g : 'failed'));
      });
    },
    [act, fetchBody, applyFor]
  );

  const loadThread = useCallback(
    async (shortId: string, how: 'open' | 'refresh') => {
      const account = accountRef.current;
      if (!account) return;
      const body = how === 'open' ? await act(adminUrls.thread(shortId)) : await fetchBody(adminUrls.thread(shortId, true));
      if (!usable(body, account) || openRef.current !== shortId) return;
      if (isOk(body) && body.thread && Array.isArray(body.messages)) {
        setThreadError(false);
        setNow(Date.now());
        setOpened(body as unknown as AdminThreadData);
      } else if (body.httpStatus === 404) {
        setOpened(null);
        setView({ kind: 'list' });
        void loadList('refresh');
      } else if (how === 'open') setThreadError(true);
    },
    [act, fetchBody, usable, loadList]
  );

  // On load: the list without the dialog; "Confirm it's you" asks first.
  useEffect(() => {
    if (!userId) return;
    const t = new URL(window.location.href).searchParams.get('t');
    if (t && /^[2-9A-HJKMNP-Z]{8}$/.test(t)) pending.current = t;
    void loadList('open');
  }, [userId, loadList]);

  // The address's ?t= is used once, then dropped.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('t')) {
      url.searchParams.delete('t');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  const openShortId = view.kind === 'thread' ? view.shortId : null;
  useLayoutEffect(() => {
    openRef.current = openShortId;
  }, [openShortId]);

  const hideEmail = useCallback((refocus: boolean) => {
    setEmail((e) => {
      if (e && refocus) {
        requestAnimationFrame(() => showEmailRef.current?.focus());
      }
      return null;
    });
  }, []);

  const openThread = useCallback(
    (shortId: string) => {
      focusOnOpen.current = shortId;
      openRef.current = shortId;
      setThreadError(false);
      setActionError(null);
      setOpened(null);
      setCard(null);
      setEmail(null);
      setDialog(null);
      setView({ kind: 'thread', shortId });
      void loadThread(shortId, 'open');
    },
    [loadThread]
  );

  // A thread named in the address opens once the list is in.
  useEffect(() => {
    if (gate === 'open' && pending.current) {
      const t = pending.current;
      pending.current = null;
      openThread(t);
    }
  }, [gate, openThread]);

  // The 30-second refresh, only while visible. Coming back to the tab is a
  // new open of the list (logged); the email hides when the tab does.
  useEffect(() => {
    if (!userId || gate !== 'open') return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      void loadList('refresh');
      if (openRef.current) void loadThread(openRef.current, 'refresh');
    };
    const start = () => {
      if (timer === null && document.visibilityState === 'visible') timer = setInterval(tick, REFRESH_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadList('open');
        if (openRef.current) void loadThread(openRef.current, 'refresh');
        start();
      } else {
        stop();
        hideEmail(false);
      }
    };
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [userId, gate, loadList, loadThread, hideEmail]);

  // The shown email counts down and hides at 60 seconds.
  const emailShown = email !== null;
  useEffect(() => {
    if (!emailShown) return;
    const timer = setInterval(() => {
      setEmail((e) => {
        if (!e) return e;
        if (e.left <= 1) {
          say('Email hidden');
          requestAnimationFrame(() => showEmailRef.current?.focus());
          return null;
        }
        return { ...e, left: e.left - 1 };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [emailShown, say]);

  // Opening a thread moves focus to its heading, once.
  useEffect(() => {
    if (opened && focusOnOpen.current === opened.thread.shortId) {
      focusOnOpen.current = null;
      headingRef.current?.focus();
    }
  }, [opened]);

  const backToList = () => {
    const from = openShortId;
    setView({ kind: 'list' });
    setOpened(null);
    setCard(null);
    setEmail(null);
    requestAnimationFrame(() => {
      if (from) rowRefs.current.get(from)?.focus();
    });
  };

  /** One action on the open thread, then the thread and list read again. */
  const doAction = useCallback(
    async (action: string, input: Record<string, unknown> = {}): Promise<AdminBody | null> => {
      const account = accountRef.current;
      const shortId = openRef.current;
      if (!shortId) return null;
      const body = await act(adminUrls.action(shortId, action), postJson(input));
      if (!usable(body, account) || openRef.current !== shortId) return null;
      if (isOk(body) || body.error === 'newer_message') {
        // A newer customer message refused a reply: the thread is read
        // again so it shows, and the reply box says why (4.3).
        setActionError(null);
        void loadThread(shortId, 'refresh');
        void loadList('refresh');
      } else setActionError(FAILED_LINE);
      return body;
    },
    [act, usable, loadThread, loadList]
  );

  const loadCard = async () => {
    const account = accountRef.current;
    const shortId = openRef.current;
    if (!shortId || card) return;
    const body = await act(adminUrls.action(shortId, 'card'));
    if (!usable(body, account) || openRef.current !== shortId) return;
    if (isOk(body) && body.card) setCard(body.card as CardData);
    else setActionError(FAILED_LINE);
  };

  const showEmail = async () => {
    const body = await doActionQuiet('email');
    if (!body) return;
    setEmail({ address: typeof body.email === 'string' ? body.email : null, left: EMAIL_SHOWN_S });
    requestAnimationFrame(() => emailRef.current?.focus());
  };

  const copyId = async () => {
    const body = await doActionQuiet('copy-id');
    if (!body || typeof body.accountId !== 'string') return;
    try {
      await navigator.clipboard.writeText(body.accountId);
      say('Account id copied');
    } catch {
      setActionError(FAILED_LINE);
    }
  };

  /** An action that changes nothing on screen but its own answer. */
  const doActionQuiet = async (action: string): Promise<AdminBody | null> => {
    const account = accountRef.current;
    const shortId = openRef.current;
    if (!shortId) return null;
    const body = await act(adminUrls.action(shortId, action), postJson({}));
    if (!usable(body, account) || openRef.current !== shortId) return null;
    if (!isOk(body)) {
      setActionError(FAILED_LINE);
      return null;
    }
    setActionError(null);
    return body;
  };

  const openDialog = (d: Dialog, from: HTMLElement) => {
    dialogOpener.current = from;
    setDialog(d);
  };
  const closeDialog = () => {
    setDialog(null);
    requestAnimationFrame(() => dialogOpener.current?.focus());
  };

  if (gate === 'loading') return <p className="text-xs font-mono text-text-muted">Loading.</p>;
  if (gate === 'hidden') {
    return <p className="text-sm font-mono text-text-secondary">{NOT_AVAILABLE}</p>;
  }
  if (gate === 'step') {
    return (
      <div className="max-w-xl">
        <h1 className="mb-4 text-lg font-display text-accent-amber">{ADMIN_HEADING}</h1>
        <section aria-labelledby="inbox-step-title" className="rounded-lg border border-border-default bg-bg-surface p-4 font-mono">
          <h2 id="inbox-step-title" className="text-sm font-semibold text-text-primary">
            {STEP_TITLE}
          </h2>
          <p className="mt-2 text-sm text-text-secondary">{STEP_TEXT}</p>
          <button type="button" className={`${PRIMARY} mt-4`} onClick={() => void loadList('click')}>
            {STEP_BUTTON}
          </button>
        </section>
      </div>
    );
  }
  if (gate === 'failed' || list === null) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-mono text-red-300">
        <span>{FAILED_LINE}</span>
        <button type="button" className={BUTTON} onClick={() => void loadList('click')}>
          Try again
        </button>
      </div>
    );
  }

  const reader = list.role === 'reader';
  const ownerView = !reader;
  const viewImage = async (imageId: string, orientation: number) => {
    const shortId = openRef.current;
    if (!shortId) return;
    try {
      const r = await fileWithStep(adminUrls.image(shortId, imageId));
      if (openRef.current !== shortId) return;
      const blob = blobOf(r);
      if (blob) setShown({ imageId, url: await uprightUrl(blob, orientation) });
      else setActionError(FAILED_LINE);
    } catch {
      setActionError(FAILED_LINE);
    }
  };

  const exportImage = async (imageId: string) => {
    const shortId = openRef.current;
    if (!shortId) return;
    try {
      const r = await fileWithStep(adminUrls.exportReport(shortId, imageId));
      const blob = blobOf(r);
      if (!blob) {
        setActionError(FAILED_LINE);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `report-${shortId}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setActionError(FAILED_LINE);
    }
  };
  const showList = !narrow || view.kind === 'list';
  const showMain = !narrow || view.kind === 'thread';
  const held = reader && list.held ? heldLine(list.held, now) : null;
  const lastMessageId = opened && opened.messages.length ? opened.messages[opened.messages.length - 1].id : null;

  return (
    <>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h1 className="text-lg font-display text-accent-amber">{ADMIN_HEADING}</h1>
        {reader && <span className="text-sm font-mono font-semibold text-accent-amber">{READER_LABEL}</span>}
      </div>
      {reader && (
        <p className="mb-4 rounded-md border border-accent-amber/40 bg-accent-amber-glow px-3 py-2 text-sm font-mono text-text-primary">{READER_BAR}</p>
      )}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <div className="md:grid md:grid-cols-[320px_minmax(0,1fr)] md:gap-6">
        {showList && (
          <nav aria-label={LIST_LABEL} className="mb-6 md:mb-0">
            <p className="mb-3 text-xs font-mono text-text-secondary">{listHeader(list, now)}</p>
            {(ownerView ? warningLines(list) : []).map((w) => (
              <p key={w} role="alert" className="mb-3 text-xs font-mono text-red-300">
                {w}
              </p>
            ))}
            {(() => {
              // The retention check (spec 4.9): the owner's only.
              const sweep = ownerView && list.sweep ? sweepLines(list.sweep, now) : null;
              if (!sweep) return null;
              return (
                <>
                  {sweep.line && (
                    <p className="mb-3 text-xs font-mono text-text-muted">{sweep.line}</p>
                  )}
                  {sweep.notice && (
                    <p className="mb-3 text-xs font-mono text-text-muted">{sweep.notice}</p>
                  )}
                  {sweep.warnings.map((w) => (
                    <p key={w} className="mb-3 text-xs font-mono text-red-300">
                      {w}
                    </p>
                  ))}
                </>
              );
            })()}
            {held && <p className="mb-3 text-xs font-mono text-red-300">{held}</p>}
            <ul className="space-y-2">
              {list.threads.map((t) => {
                const selected = openShortId === t.shortId;
                return (
                  <li key={t.shortId}>
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) rowRefs.current.set(t.shortId, el);
                        else rowRefs.current.delete(t.shortId);
                      }}
                      onClick={() => openThread(t.shortId)}
                      aria-current={selected ? 'true' : undefined}
                      aria-label={rowName(t, now)}
                      className={`w-full rounded-md border px-3 py-2.5 text-left font-mono cursor-pointer ${
                        selected ? 'border-accent-amber bg-accent-amber-glow' : 'border-border-default bg-bg-surface hover:bg-bg-hover'
                      }`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="truncate text-sm text-text-primary">{shortIdLabel(t.shortId)}</span>
                        <Chip label={adminChip(t)} />
                      </span>
                      <span className="mt-1 block text-xs text-text-muted [overflow-wrap:anywhere]">{rowLine(t, now)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {ownerView && <UnblockAddress act={act} usable={usable} accountRef={accountRef} say={say} />}
          </nav>
        )}
        {showMain && (
          <div className="min-w-0">
            {view.kind === 'thread' && (
              <section aria-labelledby="inbox-admin-thread-heading">
                {narrow && (
                  <button
                    type="button"
                    onClick={backToList}
                    className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-mono text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    <ArrowLeft size={16} aria-hidden="true" />
                    Back to threads
                  </button>
                )}
                {threadError && (
                  <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm font-mono text-red-300">
                    <span>{FAILED_LINE}</span>
                    <button type="button" className={BUTTON} onClick={() => openShortId && openThread(openShortId)}>
                      Try again
                    </button>
                  </div>
                )}
                {opened === null ? (
                  !threadError && <p className="text-xs font-mono text-text-muted">Loading the thread.</p>
                ) : (
                  <>
                    <h2 id="inbox-admin-thread-heading" ref={headingRef} tabIndex={-1} className="text-sm font-mono text-text-primary outline-none">
                      <span className="font-semibold">{shortIdLabel(opened.thread.shortId)}</span>
                      <span className="text-text-muted"> &middot; {kindLabel(opened.thread.kind)}</span>
                    </h2>
                    {opened.thread.held && (
                      <div className="mt-3 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm font-mono text-red-300">
                        <p className="font-semibold">{heldNote(opened.thread.heldReason ?? null, opened.thread.kind)}</p>
                        <p className="mt-1">{HELD_TAIL}</p>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {opened.thread.state !== 'closed' && (
                        <button type="button" className={BUTTON} onClick={() => void doAction('state', { state: 'closed' })}>
                          Close thread
                        </button>
                      )}
                      {!opened.thread.held && (
                        <button type="button" className={BUTTON} onClick={() => void doAction('hold')}>
                          Hold
                        </button>
                      )}
                      {ownerView && opened.thread.held && (
                        <button type="button" className={BUTTON} onClick={() => void doAction('lift')}>
                          Lift hold
                        </button>
                      )}
                      {ownerView &&
                        (opened.thread.blocked ? (
                          <button type="button" className={BUTTON} onClick={() => void doAction('unblock')}>
                            Unblock account
                          </button>
                        ) : (
                          <button type="button" className={DANGER} onClick={(e) => openDialog({ kind: 'block' }, e.currentTarget)}>
                            Block account
                          </button>
                        ))}
                    </div>
                    {actionError && (
                      <p role="alert" className="mt-3 text-sm font-mono text-red-300">
                        {actionError}
                      </p>
                    )}
                    <details
                      className="mt-4 rounded-lg border border-border-default bg-bg-surface px-3 py-2 font-mono"
                      onToggle={(e) => {
                        if ((e.currentTarget as HTMLDetailsElement).open) void loadCard();
                      }}
                    >
                      <summary className="min-h-11 cursor-pointer py-2 text-sm text-text-primary md:min-h-0 md:pointer-coarse:min-h-11">
                        {CARD_TITLE} <span className="text-xs text-text-muted">({CARD_NOTE})</span>
                      </summary>
                      {card ? (
                        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 pb-2 text-sm">
                          {ownerView && card.account && (
                            <CardRow label="Account">
                              <span>&hellip;{card.account}</span>{' '}
                              <button type="button" className={`${BUTTON} ml-2`} onClick={() => void copyId()}>
                                Copy id
                              </button>
                            </CardRow>
                          )}
                          <CardRow label="Signed up">{card.signedUp ?? 'Unknown'}</CardRow>
                          <CardRow label="Plan">{planLabel(card.plan)}</CardRow>
                          <CardRow label="Balance">{balanceLabel(card.balance)}</CardRow>
                          <CardRow label="Status">{statusLabel(card.status)}</CardRow>
                          <CardRow label="Sent from">{sentFromLabel(card.sentFrom)}</CardRow>
                          {ownerView && (
                            <CardRow label="Email">
                              {email ? (
                                <>
                                  <span ref={emailRef} tabIndex={-1} className="outline-none [overflow-wrap:anywhere]">
                                    {email.address ?? 'No verified address'}
                                  </span>{' '}
                                  <span className="text-xs text-text-muted">{hidesIn(email.left)}</span>
                                </>
                              ) : (
                                <button type="button" ref={showEmailRef} className={BUTTON} onClick={() => void showEmail()}>
                                  Show email
                                </button>
                              )}
                            </CardRow>
                          )}
                        </dl>
                      ) : (
                        <p className="pb-2 text-xs text-text-muted">Opening the card.</p>
                      )}
                    </details>
                    <div role="log" aria-label="Messages in this conversation" className="mt-4 space-y-3">
                      {opened.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`max-w-[85%] rounded-lg border px-3 py-2.5 font-mono ${
                            m.author === 'customer' ? 'border-border-strong bg-bg-elevated' : 'ml-auto border-accent-teal/50 bg-accent-teal-muted/40'
                          }`}
                        >
                          <p className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-text-muted">
                            <span>
                              {adminAuthor(m.author)} &middot; {whenLine(m.createdAt, now)}
                            </span>
                            {/* Not on a screenshot held for a report: its placeholder
                                offers Lift report hold (DESIGN 2026-12-14-041 item 4.4). */}
                            {ownerView && !m.removed && !(m.image && 'held' in m.image && m.image.held) && (
                              <button
                                type="button"
                                className="min-h-11 px-1 text-xs text-red-300 underline md:min-h-6 md:pointer-coarse:min-h-11 cursor-pointer"
                                onClick={(e) => openDialog({ kind: 'remove', messageId: m.id }, e.currentTarget)}
                              >
                                Remove
                              </button>
                            )}
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-text-primary [overflow-wrap:anywhere]">{m.body}</p>
                          {m.image && 'notShown' in m.image && <p className="mt-2 text-xs text-text-muted">{READER_IMAGE_LINE}</p>}
                          {m.image && !('notShown' in m.image) && (() => {
                            const img = m.image;
                            const state = ownerImageState(img);
                            if (state === 'removed') return <p className="mt-2 text-xs text-text-muted">{IMAGE_REMOVED}</p>;
                            const link =
                              'min-h-11 min-w-11 px-1 text-xs text-text-secondary underline hover:text-text-primary md:min-h-6 md:min-w-0 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11 cursor-pointer';
                            // Spec draft 10, 4.12: a removed image a freeze still keeps can be held.
                            if (state === 'removed_holdable') {
                              return (
                                <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-text-muted">
                                  <span>{IMAGE_REMOVED_KEPT}</span>
                                  <button type="button" className={link} onClick={(e) => openDialog({ kind: 'hold', imageId: img.id }, e.currentTarget)}>
                                    {IMAGE_HOLD}
                                  </button>
                                </p>
                              );
                            }
                            if (state === 'held') {
                              return (
                                <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-text-muted">
                                  <span>{IMAGE_HELD}</span>
                                  <button type="button" className={link} onClick={() => void exportImage(img.id)}>
                                    {IMAGE_EXPORT}
                                  </button>
                                  <button type="button" className={link} onClick={(e) => openDialog({ kind: 'lift', imageId: img.id }, e.currentTarget)}>
                                    {IMAGE_LIFT}
                                  </button>
                                </p>
                              );
                            }
                            return (
                              <div className="mt-2">
                                {shown?.imageId === img.id && (
                                  // eslint-disable-next-line @next/next/no-img-element -- an object URL from memory, released on Close
                                  <img src={shown.url} alt={imagePlaceholder(img)} className="mb-1 block max-h-96 max-w-full rounded border border-border-default object-contain" />
                                )}
                                <p className="flex flex-wrap items-center gap-x-3 text-xs text-text-muted">
                                  <span className="[overflow-wrap:anywhere]">{imagePlaceholder(img)}</span>
                                  {shown?.imageId === img.id ? (
                                    <button type="button" className={link} onClick={() => setShown(null)}>
                                      {IMAGE_HIDE}
                                    </button>
                                  ) : (
                                    <button type="button" className={link} onClick={() => void viewImage(img.id, img.orientation)}>
                                      {IMAGE_VIEW}
                                    </button>
                                  )}
                                  <button type="button" className={link} onClick={(e) => openDialog({ kind: 'hold', imageId: img.id }, e.currentTarget)}>
                                    {IMAGE_HOLD}
                                  </button>
                                </p>
                              </div>
                            );
                          })()}
                        </div>
                      ))}
                    </div>
                    {lastMessageId && (
                      <ReplyForm
                        key={`reply:${userId ?? ''}:${opened.thread.shortId}`}
                        shortId={opened.thread.shortId}
                        onSend={async (body, clientKey) => {
                          const r = await doAction('reply', { body, clientKey, seenMessageId: lastMessageId });
                          if (r && isOk(r)) say('Message sent');
                          return r;
                        }}
                      />
                    )}
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </div>
      {dialog && (
        <ConfirmDialog
          text={dialog.kind === 'block' ? BLOCK_ASK : dialog.kind === 'remove' ? REMOVE_ASK : dialog.kind === 'hold' ? HOLD_ASK : LIFT_ASK}
          confirm={dialog.kind === 'block' ? 'Block account' : dialog.kind === 'remove' ? 'Remove' : dialog.kind === 'hold' ? IMAGE_HOLD : IMAGE_LIFT}
          onCancel={closeDialog}
          onConfirm={() => {
            const d = dialog;
            closeDialog();
            void (async () => {
              if (d.kind === 'block') await doAction('block');
              else if (d.kind === 'remove') {
                const r = await doAction('remove', { messageId: d.messageId });
                if (r && r.httpStatus === 409) setActionError(HELD_REMOVE_LINE);
              } else if (d.kind === 'hold') {
                setShown(null);
                const r = await doAction('hold-report', { imageId: d.imageId });
                if (r && isOk(r) && r.present === false) setActionError(HOLD_GONE_LINE);
                if (r && isOk(r) && r.present === null) setActionError(HOLD_UNCHECKED_LINE);
              } else await doAction('lift-report', { imageId: d.imageId });
            })();
          }}
        />
      )}
    </>
  );
}

function blobOf(r: { blob: Blob } | AdminBody): Blob | null {
  return 'blob' in r && r.blob instanceof Blob ? r.blob : null;
}

function CardRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-text-muted">{label}</dt>
      <dd className="min-w-0 text-text-primary">{children}</dd>
    </>
  );
}

/** The reply box: it belongs to the thread on screen (keyed by it), so a
 *  switch empties it. A refused send keeps the text; a newer customer
 *  message says so and shows it. */
function ReplyForm({ shortId, onSend }: { shortId: string; onSend: (body: string, clientKey: string) => Promise<AdminBody | null> }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyFor = useRef<{ text: string; key: string } | null>(null);
  const tooLong = overLimit(body);

  const send = async () => {
    if (busy) return;
    const text = body;
    if (!text.trim()) return setError(sendErrorLine('empty', null));
    if (tooLong) return setError(sendErrorLine('too_long', null));
    if (!keyFor.current || keyFor.current.text !== text) keyFor.current = { text, key: newClientKey() };
    setBusy(true);
    setError(null);
    const r = await onSend(text, keyFor.current.key);
    setBusy(false);
    if (r && isOk(r)) {
      setBody('');
      keyFor.current = null;
    } else if (r && r.error === 'newer_message') setError(NEWER_LINE);
    else if (r) setError(FAILED_LINE);
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void send();
    }
  };
  const id = `inbox-admin-reply-${shortId}`;
  return (
    <form onSubmit={onSubmit} className="mt-4 rounded-lg border border-border-default bg-bg-surface p-4 font-mono">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-text-primary">
        {replyLabel(shortId)}
      </label>
      <p id={`${id}-hint`} className="mb-2 text-xs text-text-muted">
        {REPLY_HINT}
      </p>
      <textarea
        id={id}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={onKeyDown}
        rows={5}
        aria-describedby={`${id}-hint ${id}-counter`}
        aria-invalid={tooLong || undefined}
        className="block w-full resize-y rounded-md border border-border-default bg-bg-elevated px-3 py-2 text-base text-text-primary md:text-sm [overflow-wrap:anywhere]"
      />
      <p id={`${id}-counter`} className={`mt-2 text-xs ${tooLong ? 'text-red-400' : 'text-text-muted'}`}>
        {counterText(body)}
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      <div className="sticky bottom-0 mt-3 flex justify-end bg-bg-surface py-1">
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy ? 'Sending' : sendLabel(shortId)}
        </button>
      </div>
    </form>
  );
}

/** Block and Remove ask first: focus starts on Cancel, Escape closes, and
 *  focus returns to the button that opened it. */
function ConfirmDialog({ text, confirm, onCancel, onConfirm }: { text: string; confirm: string; onCancel: () => void; onConfirm: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="inbox-dialog-text" className="w-full max-w-md rounded-lg border border-border-strong bg-bg-surface p-4 font-mono">
        <p id="inbox-dialog-text" className="text-sm text-text-primary">
          {text}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" ref={cancelRef} className={BUTTON} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={DANGER} onClick={onConfirm}>
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

/** "Unblock an address" (4.13): owner only. The address goes to the server
 *  once, to be hashed; it is not kept here after the answer. */
function UnblockAddress({
  act,
  usable,
  accountRef,
  say,
}: {
  act: (url: string, init?: RequestInit) => Promise<AdminBody>;
  usable: (body: AdminBody, account: string | null | undefined) => boolean;
  accountRef: { current: string | null | undefined };
  say: (words: string) => void;
}) {
  const [address, setAddress] = useState('');
  const [line, setLine] = useState<string | null>(null);
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const account = accountRef.current;
    const body = await act(adminUrls.unblockAddress(), postJson({ email: address }));
    if (!usable(body, account)) return;
    setAddress('');
    const words = !isOk(body) ? FAILED_LINE : body.removed === 1 ? 'Unblocked.' : 'No block matched that address.';
    setLine(words);
    say(words);
  };
  return (
    <details className="mt-6 rounded-lg border border-border-default bg-bg-surface px-3 py-2 font-mono">
      <summary className="min-h-11 cursor-pointer py-2 text-sm text-text-primary md:min-h-0 md:pointer-coarse:min-h-11">{UNBLOCK_ADDRESS_TITLE}</summary>
      <form onSubmit={onSubmit} className="pb-2">
        <label htmlFor="inbox-unblock-address" className="mb-1 block text-xs uppercase tracking-wider text-text-muted">
          {UNBLOCK_ADDRESS_LABEL}
        </label>
        <input
          id="inbox-unblock-address"
          type="email"
          autoComplete="off"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="block w-full min-h-11 rounded-md border border-border-default bg-bg-elevated px-3 text-base text-text-primary md:min-h-9 md:text-sm md:pointer-coarse:min-h-11"
        />
        <button type="submit" className={`${BUTTON} mt-2`} disabled={!address.trim()}>
          Unblock
        </button>
        {line && <p className="mt-2 text-xs text-text-secondary">{line}</p>}
      </form>
    </details>
  );
}
