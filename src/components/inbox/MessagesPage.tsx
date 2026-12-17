'use client';

/**
 * Help & messages, the person's side of the support inbox
 * (specs/support-inbox.md draft 8, 4.2, 4.5; DESIGN screens.md sections 1,
 * 3 to 5). Text only in this build; screenshots come with 4.11.
 *
 * - The account: everything on the page belongs to the account signed in
 *   when it was fetched. On a change of account the page empties, and an
 *   answer that comes back for the old account is thrown away.
 * - Nothing is stored on the device; every answer is no-store.
 * - A 30-second refresh while the page is open and visible, which never
 *   moves focus or scroll, and stops on leaving, on tab hide and on sign-out.
 * - From 768 px the list sits beside the conversation; under it, the
 *   conversation is its own view with "Back to messages".
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Show, SignInButton, useAuth } from '@clerk/react';
import { useInboxStore } from '@/stores/inboxStore';
import { uprightUrl } from '@/lib/support/upright';
import { INBOX_KINDS, kindLabel, type InboxKind } from '@/lib/support/text';
import {
  ADD_SCREENSHOT,
  BACK_LABEL,
  EMPTY_LINE,
  IMAGE_ALT,
  IMAGE_REMOVED_LINE,
  REMOVE_LABEL,
  SCREENSHOT_HINT,
  HEADING,
  KIND_LABEL,
  KIND_NONE,
  LEAD,
  MESSAGE_LABEL,
  NEW_PLACEHOLDER,
  REPLY_PLACEHOLDER,
  SIGN_IN_TO_WRITE,
  SUPPORT_ADDRESS,
  WARNING_LINE,
  authorLabel,
  chipLabel,
  counterAnnouncement,
  counterText,
  fetchImage,
  fetchThread,
  fetchThreads,
  fetchUnread,
  imageLine,
  markSeen,
  messageWhen,
  newClientKey,
  newestAt,
  overLimit,
  pickedFileHint,
  removeImage,
  rowName,
  sendErrorLine,
  sendReply,
  shortIdLabel,
  shortWhen,
  sourcePageOf,
  startThread,
  startedLine,
  type GetToken,
  type SendError,
  type ThreadMessage,
  type ThreadSummary,
} from '@/lib/support/client';

const REFRESH_MS = 30_000;
const NARROW_QUERY = '(max-width: 767.98px)';

/** `list`: the conversations (with the new-message form beside them from
 *  768 px); `new`: the form on its own on a phone; `thread`: one conversation. */
type View = { kind: 'list' } | { kind: 'new' } | { kind: 'thread'; shortId: string };

interface Opened {
  shortId: string;
  thread: ThreadSummary;
  messages: ThreadMessage[];
}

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

const chipClass: Record<'Waiting' | 'Answered' | 'Closed', string> = {
  Waiting: 'border-accent-amber/60 text-accent-amber',
  Answered: 'border-accent-teal/60 text-accent-teal',
  Closed: 'border-border-strong text-text-muted',
};

function Chip({ label }: { label: 'Waiting' | 'Answered' | 'Closed' }) {
  return <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-mono ${chipClass[label]}`}>{label}</span>;
}

export default function MessagesPage() {
  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-lg font-display text-accent-amber mb-2">{HEADING}</h1>
      <Show when="signed-out">
        <SignedOut />
      </Show>
      <Show when="signed-in">
        <Inbox />
      </Show>
    </div>
  );
}

function SignedOut() {
  return (
    <div className="space-y-4 text-sm font-mono text-text-secondary">
      <p className="max-w-xl">{LEAD}</p>
      <p>
        {SIGN_IN_TO_WRITE}{' '}
        <a className="text-accent-amber underline" href={`mailto:${SUPPORT_ADDRESS}`}>
          {SUPPORT_ADDRESS}
        </a>
        .
      </p>
      <SignInButton mode="modal">
        <button
          type="button"
          className="inline-flex min-h-11 items-center rounded-md bg-accent-amber px-4 text-sm font-mono font-semibold text-bg-primary hover:bg-accent-amber-strong md:min-h-0 md:py-2 md:pointer-coarse:min-h-11 cursor-pointer"
        >
          Sign in
        </button>
      </SignInButton>
    </div>
  );
}

function Inbox() {
  const { userId, getToken } = useAuth();
  const narrow = useNarrow();
  const setUnread = useInboxStore((s) => s.setUnread);
  const sourcePage = useInboxStore((s) => s.sourcePage);

  // The account everything below belongs to; an answer for another is dropped.
  const accountRef = useRef<string | null | undefined>(userId);
  useLayoutEffect(() => {
    accountRef.current = userId;
  }, [userId]);
  const [owner, setOwner] = useState<string | null | undefined>(userId);
  const [threads, setThreads] = useState<ThreadSummary[] | null>(null);
  const [listError, setListError] = useState(false);
  // A conversation's read failed (AUDIT r1 L6): said, with Try again.
  const [threadError, setThreadError] = useState(false);
  // A thread named in the address (?t=, the email's link) opens first. The
  // inbox renders only in the browser, once the session is known.
  const [view, setView] = useState<View>(() => {
    const t = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('t');
    return t && /^[2-9A-HJKMNP-Z]{8}$/.test(t) ? { kind: 'thread', shortId: t } : { kind: 'list' };
  });
  const [opened, setOpened] = useState<Opened | null>(null);
  const [announce, setAnnounce] = useState('');
  // "today" and the times on screen are read against this, updated with
  // each answer, so a render never reads the clock.
  const [now, setNow] = useState(() => Date.now());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusOnOpen = useRef<string | null>(null);
  // "New message" moves focus into the box.
  const newFocus = useRef(false);
  // After a new message is sent, focus stays in the emptied box of its
  // conversation (DESIGN screens.md section 4).
  const focusReply = useRef(false);
  // The conversation in view: an answer for any other is dropped (AUDIT r1 M3).
  const openRef = useRef<string | null>(null);
  // Each send is said, even the same words twice (AUDIT r1 L8).
  const sayOnce = useCallback((words: string) => {
    setAnnounce('');
    setTimeout(() => setAnnounce(words), 60);
  }, []);

  const token = useCallback(
    (opts?: { fresh?: boolean }) => getToken(opts?.fresh ? { skipCache: true } : undefined),
    [getToken]
  );
  const forAccount = useCallback(<T,>(account: string | null | undefined, apply: () => T): T | undefined => {
    if (accountRef.current !== account) return undefined;
    return apply();
  }, []);
  const setUnreadFor = useCallback(
    (account: string, n: number) => {
      if (accountRef.current === account) setUnread(account, n);
    },
    [setUnread]
  );
  const refreshUnread = useCallback(async () => {
    const account = accountRef.current;
    if (!account) return;
    const u = await fetchUnread(token);
    if (u.ok) setUnreadFor(account, u.data.unread);
  }, [token, setUnreadFor]);

  // A change of account empties the page at once.
  if (owner !== userId) {
    setOwner(userId);
    setThreads(null);
    setOpened(null);
    setView({ kind: 'list' });
    setListError(false);
    setThreadError(false);
  }

  const loadList = useCallback(async () => {
    const account = accountRef.current;
    if (!account) return;
    const r = await fetchThreads(token);
    forAccount(account, () => {
      setNow(Date.now());
      // An answer with no list is a failed read (AUDIT r1 L6).
      if (r.ok && Array.isArray(r.data.threads)) {
        setThreads(r.data.threads);
        setListError(false);
      } else setListError(true);
    });
  }, [token, forAccount]);

  const loadThread = useCallback(
    async (shortId: string) => {
      const account = accountRef.current;
      if (!account) return;
      const r = await fetchThread(token, shortId);
      forAccount(account, () => {
        if (openRef.current !== shortId) return;
        if (!r.ok || !r.data.thread || !Array.isArray(r.data.messages)) {
          if (!r.ok && r.error === 'not_found') {
            setOpened(null);
            setView({ kind: 'list' });
          } else setThreadError(true);
          return;
        }
        setThreadError(false);
        setNow(Date.now());
        setOpened({ shortId, thread: r.data.thread, messages: r.data.messages });
        // Opening a thread clears its mark up to the newest message shown;
        // then the badge and the list are read again (AUDIT r1 L7).
        const seen = newestAt(r.data.messages);
        if (r.data.thread.unread && seen !== null) {
          void markSeen(token, shortId, seen).then((m) => {
            if (!m.ok) return;
            void refreshUnread();
            void loadList();
          });
        }
      });
    },
    [token, forAccount, refreshUnread, loadList]
  );

  // The list, on load and on a change of account.
  useEffect(() => {
    if (userId) void loadList();
  }, [userId, loadList]);

  const openShortId = view.kind === 'thread' ? view.shortId : null;
  useLayoutEffect(() => {
    openRef.current = openShortId;
  }, [openShortId]);
  useEffect(() => {
    if (openShortId) void loadThread(openShortId);
  }, [openShortId, loadThread]);

  // The address's ?t= is used once, then dropped (AUDIT r1 L7).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('t')) {
      url.searchParams.delete('t');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  // The 30-second refresh: only while visible; never moves focus or scroll.
  useEffect(() => {
    if (!userId) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      void loadList();
      void refreshUnread();
      if (openShortId) void loadThread(openShortId);
    };
    const start = () => {
      if (timer === null && document.visibilityState === 'visible') timer = setInterval(tick, REFRESH_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop());
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [userId, openShortId, loadList, loadThread, refreshUnread]);

  // Opening a conversation moves focus to its heading, once; the refresh
  // never moves it.
  useEffect(() => {
    if (opened && focusOnOpen.current === opened.shortId) {
      focusOnOpen.current = null;
      headingRef.current?.focus();
    }
  }, [opened]);

  const openThread = (shortId: string) => {
    focusOnOpen.current = shortId;
    openRef.current = shortId;
    setThreadError(false);
    setOpened(null);
    setView({ kind: 'thread', shortId });
  };

  const backToList = () => {
    const from = view.kind === 'thread' ? view.shortId : null;
    setView({ kind: 'list' });
    setOpened(null);
    requestAnimationFrame(() => {
      if (from) rowRefs.current.get(from)?.focus();
    });
  };

  const noThreads = threads !== null && threads.length === 0;
  const showList = !narrow || view.kind === 'list';
  const showMain = !narrow || view.kind !== 'list' || threads === null || noThreads;

  return (
    <>
      <p className="mb-6 max-w-xl text-sm font-mono text-text-secondary">{LEAD}</p>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <div className="md:grid md:grid-cols-[320px_minmax(0,1fr)] md:gap-6">
        {showList && (
          <nav aria-label="Your conversations" className="mb-6 md:mb-0">
            {threads !== null && threads.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setView({ kind: 'new' });
                  setOpened(null);
                  newFocus.current = true;
                }}
                className="mb-3 w-full min-h-11 rounded-md border border-border-default bg-bg-elevated px-4 text-sm font-mono text-text-primary hover:bg-bg-hover md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer"
              >
                New message
              </button>
            )}
            {listError && <p className="text-xs font-mono text-red-400" role="alert">{sendErrorLine('failed', null)}</p>}
            {threads !== null && threads.length > 0 && (
              <ul className="space-y-2">
                {threads.map((t) => {
                  const selected = view.kind === 'thread' && view.shortId === t.shortId;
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
                          <span className="flex min-w-0 items-center gap-1.5 text-sm text-text-primary">
                            {t.unread && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-accent-amber" />}
                            <span className="truncate">{kindLabel(t.kind)}</span>
                          </span>
                          <Chip label={chipLabel(t)} />
                        </span>
                        <span className="mt-1 block text-xs text-text-muted">
                          {shortIdLabel(t.shortId)} &middot; {shortWhen(t.updatedAt, now)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </nav>
        )}
        {showMain && (
          <div className="min-w-0">
            {view.kind !== 'thread' ? (
              <>
                {narrow && view.kind === 'new' && (
                  <button
                    type="button"
                    onClick={() => setView({ kind: 'list' })}
                    className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-mono text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    <ArrowLeft size={16} aria-hidden="true" />
                    {BACK_LABEL}
                  </button>
                )}
                <Composer
                  focusOnMountRef={newFocus}
                  key={`new:${userId ?? ''}`}
                  mode="new"
                  onSend={async (input) => {
                    const account = accountRef.current;
                    const r = await startThread(token, { kind: input.kind, body: input.body, clientKey: input.clientKey, sourcePage: sourcePageOf(sourcePage) }, input.image);
                    return forAccount(account, () => {
                      if (r.ok) {
                        sayOnce('Message sent');
                        void loadList();
                        openThread(r.data.shortId);
                        focusOnOpen.current = null;
                        focusReply.current = true;
                      }
                      return r;
                    }) ?? { ok: false, error: 'failed', retryAt: null, status: 0 };
                  }}
                />
                {noThreads && <p className="mt-4 text-xs font-mono text-text-muted">{EMPTY_LINE}</p>}
              </>
            ) : (
              <section aria-labelledby="inbox-thread-heading">
                {narrow && (
                  <button
                    type="button"
                    onClick={backToList}
                    className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-mono text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    <ArrowLeft size={16} aria-hidden="true" />
                    {BACK_LABEL}
                  </button>
                )}
                {threadError && (
                  <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm font-mono text-red-300">
                    <span>{sendErrorLine('failed', null)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setThreadError(false);
                        if (openShortId) void loadThread(openShortId);
                      }}
                      className="min-h-11 rounded-md border border-red-400/40 px-3 text-text-primary hover:bg-bg-hover md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer"
                    >
                      Try again
                    </button>
                  </div>
                )}
                {opened === null ? (
                  !threadError && <p className="text-xs font-mono text-text-muted">Loading the conversation.</p>
                ) : (
                  <>
                    <h2 id="inbox-thread-heading" ref={headingRef} tabIndex={-1} className="text-sm font-mono text-text-primary outline-none">
                      <span className="font-semibold">{kindLabel(opened.thread.kind)}</span>
                      <span className="text-text-muted"> &middot; {shortIdLabel(opened.shortId)}</span>
                    </h2>
                    <p className="mt-1 mb-4 text-xs font-mono text-text-muted">{startedLine(opened.thread, now)}</p>
                    <div role="log" aria-label="Messages in this conversation" className="space-y-3">
                      {opened.messages.map((m, i) => (
                        <div
                          key={`${m.createdAt}-${i}`}
                          className={`max-w-[85%] rounded-lg border px-3 py-2.5 font-mono ${
                            m.author === 'customer' ? 'ml-auto border-border-strong bg-bg-elevated' : 'border-accent-teal/50 bg-accent-teal-muted/40'
                          }`}
                        >
                          <p className="text-xs text-text-muted">
                            {authorLabel(m.author)} &middot; {messageWhen(m.createdAt, now)}
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-text-primary [overflow-wrap:anywhere]">{m.body}</p>
                          {m.image === 'removed' && <p className="mt-2 text-xs text-text-muted">{IMAGE_REMOVED_LINE}</p>}
                          {m.image && m.image !== 'removed' && (
                            <OwnScreenshot
                              key={m.image.id}
                              getToken={token}
                              shortId={opened.shortId}
                              image={m.image}
                              onRemoved={() => void loadThread(opened.shortId)}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="mt-4">
                      <Composer
                        key={`reply:${userId ?? ''}:${opened.shortId}`}
                        focusOnMountRef={focusReply}
                        mode="reply"
                        onSend={async (input) => {
                          const account = accountRef.current;
                          const shortId = opened.shortId;
                          const r = await sendReply(token, shortId, { body: input.body, clientKey: input.clientKey }, input.image);
                          return forAccount(account, () => {
                            if (r.ok) {
                              sayOnce('Message sent');
                              void loadThread(shortId);
                              void loadList();
                            }
                            return r;
                          }) ?? { ok: false, error: 'failed', retryAt: null, status: 0 };
                        }}
                      />
                    </div>
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </>
  );
}

type SendResult = { ok: true } | { ok: false; error: SendError; retryAt: number | null };

interface ComposerProps {
  mode: 'new' | 'reply';
  /** Set by "New message": the box takes focus once, on mount. */
  focusOnMountRef?: { current: boolean };
  onSend: (input: { kind: InboxKind | null; body: string; clientKey: string; image: Uint8Array | null }) => Promise<SendResult>;
}

type OwnImage = Exclude<NonNullable<ThreadMessage['image']>, 'removed'>;

/** The person's own screenshot, shown from memory, with their Remove (4.11).
 *  Nothing is kept on the device: the object URL goes with the view. */
function OwnScreenshot({ getToken, shortId, image, onRemoved }: { getToken: GetToken; shortId: string; image: OwnImage; onRemoved: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    void (async () => {
      const blob = await fetchImage(getToken, shortId, image.id);
      if (!blob) {
        if (live) setFailed(true);
        return;
      }
      made = await uprightUrl(blob, image.orientation).catch(() => URL.createObjectURL(blob));
      if (live) setUrl(made);
      else URL.revokeObjectURL(made);
    })();
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [getToken, shortId, image.id, image.orientation]);
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const r = await removeImage(getToken, shortId, image.id);
    setBusy(false);
    if (r.ok) onRemoved();
    else setFailed(true);
  };
  return (
    <div className="mt-2">
      {url && (
        // eslint-disable-next-line @next/next/no-img-element -- an object URL from memory, never a stored address
        <img src={url} alt={IMAGE_ALT} className="block max-h-80 max-w-full rounded border border-border-default object-contain" />
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
        <span>{imageLine(image.kind)}</span>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={busy}
          className="min-h-11 min-w-11 rounded-md px-2 text-text-secondary underline-offset-2 hover:text-text-primary hover:underline disabled:opacity-40 md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer"
        >
          {REMOVE_LABEL}
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-1 text-xs text-red-300">
          {sendErrorLine('failed', null)}
        </p>
      )}
    </div>
  );
}

/** The form: kind (new only), the box, the warning, the counter, Send.
 *  Enter is a new line; Cmd or Ctrl+Enter sends. A retry of the same text
 *  reuses its key, so it is never stored twice. */
function Composer({ mode, onSend, focusOnMountRef }: ComposerProps) {
  const [kind, setKind] = useState<InboxKind | ''>('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [image, setImage] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const keyFor = useRef<{ text: string; image: Uint8Array | null; key: string } | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = `inbox-${mode}`;
  const tooLong = overLimit(body);
  useEffect(() => {
    if (focusOnMountRef?.current) {
      focusOnMountRef.current = false;
      boxRef.current?.focus();
    }
  }, [focusOnMountRef]);
  const counterSay = counterAnnouncement(body);

  const send = async () => {
    if (busy) return;
    const text = body;
    if (!text.trim()) {
      setError(sendErrorLine('empty', null));
      return;
    }
    if (tooLong) {
      setError(sendErrorLine('too_long', null));
      return;
    }
    const bytes = image?.bytes ?? null;
    if (!keyFor.current || keyFor.current.text !== text || keyFor.current.image !== bytes) keyFor.current = { text, image: bytes, key: newClientKey() };
    setBusy(true);
    setError(null);
    const r = await onSend({ kind: kind === '' ? null : kind, body: text, clientKey: keyFor.current.key, image: bytes });
    setBusy(false);
    if (r.ok) {
      setBody('');
      setKind('');
      setImage(null);
      keyFor.current = null;
      boxRef.current?.focus();
    } else {
      setError(sendErrorLine(r.error, r.retryAt));
    }
  };

  const pick = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    const hint = pickedFileHint(file);
    if (hint) {
      setError(sendErrorLine(hint, null));
      return;
    }
    setError(null);
    setImage({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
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

  return (
    <form onSubmit={onSubmit} className="rounded-lg border border-border-default bg-bg-surface p-4 font-mono" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="mb-3 text-sm font-semibold text-text-primary">
        {mode === 'new' ? 'New message' : 'Reply'}
      </h2>
      {mode === 'new' && (
        <div className="mb-3">
          <label htmlFor={`${id}-kind`} className="mb-1 block text-xs uppercase tracking-wider text-text-muted">
            {KIND_LABEL}
          </label>
          <select
            id={`${id}-kind`}
            value={kind}
            onChange={(e) => setKind(e.target.value as InboxKind | '')}
            className="w-full min-h-11 rounded-md border border-border-default bg-bg-elevated px-3 text-sm text-text-primary md:min-h-9 md:pointer-coarse:min-h-11"
          >
            <option value="">{KIND_NONE}</option>
            {INBOX_KINDS.map((k) => (
              <option key={k.code} value={k.code}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <label htmlFor={`${id}-body`} className="mb-1 block text-xs uppercase tracking-wider text-text-muted">
        {MESSAGE_LABEL}
      </label>
      <textarea
        id={`${id}-body`}
        ref={boxRef}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={onKeyDown}
        rows={5}
        placeholder={mode === 'new' ? NEW_PLACEHOLDER : REPLY_PLACEHOLDER}
        aria-describedby={`${id}-warning ${id}-counter`}
        aria-invalid={tooLong || undefined}
        className="block w-full resize-y rounded-md border border-border-default bg-bg-elevated px-3 py-2 text-base text-text-primary placeholder:text-text-muted md:text-sm [overflow-wrap:anywhere]"
      />
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-text-muted">
        <p id={`${id}-warning`}>{WARNING_LINE}</p>
        <p id={`${id}-counter`} className={tooLong ? 'text-red-400' : undefined}>
          {counterText(body)}
        </p>
      </div>
      <p className="sr-only" aria-live="polite">
        {counterSay ?? ''}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
        {image ? (
          <>
            <span className="min-w-0 max-w-full truncate text-text-secondary">{image.name}</span>
            <button
              type="button"
              onClick={() => setImage(null)}
              className="min-h-11 min-w-11 rounded-md px-2 text-text-secondary hover:text-text-primary hover:underline md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer"
            >
              {REMOVE_LABEL}
            </button>
          </>
        ) : (
          <>
            <label className="inline-flex min-h-11 items-center rounded-md border border-border-default px-3 text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-within:outline focus-within:outline-2 focus-within:outline-accent-amber md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer">
              {ADD_SCREENSHOT}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg"
                className="sr-only"
                onChange={(e) => void pick(e.target.files?.[0])}
              />
            </label>
            <span className="hidden md:inline">{SCREENSHOT_HINT}</span>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300 [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
      <div className="sticky bottom-0 mt-3 flex justify-end bg-bg-surface py-1">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md bg-accent-amber px-4 text-sm font-semibold text-bg-primary hover:bg-accent-amber-strong disabled:opacity-40 md:min-h-9 md:pointer-coarse:min-h-11 cursor-pointer"
        >
          {busy ? 'Sending' : 'Send'}
        </button>
      </div>
    </form>
  );
}
