/**
 * The person's inbox page, its words and its calls (specs/support-inbox.md
 * draft 8, 4.2; DESIGN design/support-inbox/screens.md section 1). Pure but
 * for the calls, which take the session's token getter, so the page and the
 * tests drive the same code. Nothing here is kept on the device.
 */

import { BODY_MAX, codePoints, kindLabel, parseSourcePage, type InboxKind } from './text';

export const SUPPORT_ADDRESS = 'support@spritebrew.com';

export interface ThreadSummary {
  shortId: string;
  kind: InboxKind | null;
  state: 'new' | 'open' | 'answered' | 'closed';
  createdAt: number;
  updatedAt: number;
  lastCustomerAt: number | null;
  lastAdminAt: number | null;
  unread: boolean;
}

export interface ThreadMessage {
  author: 'customer' | 'admin';
  body: string;
  createdAt: number;
}

// ---------------------------------------------------------------------------
// Words.

export const HEADING = 'Help & messages';
// The reply-time part is George's (Q6): it waits for his words with G.
export const LEAD = 'Write to us here, about anything. We answer within 3 business days, and we email you when a reply is waiting.';
export const EMPTY_LINE = 'No messages yet. Your conversations with us show here.';
export const WARNING_LINE = "Don't send passwords or card numbers.";
export const KIND_LABEL = 'What is it about? (optional)';
export const KIND_NONE = 'Choose one';
export const MESSAGE_LABEL = 'Your message';
export const NEW_PLACEHOLDER = 'Tell us what happened, or what you need';
export const REPLY_PLACEHOLDER = 'Write a reply';
export const BACK_LABEL = 'Back to messages';
export const SIGNED_OUT_LINE = 'Trouble signing in? Email';
export const SIGN_IN_TO_WRITE = 'Sign in to write to us, or email';

/** The chip a person sees: theirs waiting, answered, or closed. */
export function chipLabel(t: Pick<ThreadSummary, 'state' | 'lastCustomerAt' | 'lastAdminAt'>): 'Waiting' | 'Answered' | 'Closed' {
  if (t.state === 'closed') return 'Closed';
  const waiting = t.lastCustomerAt !== null && t.lastCustomerAt > (t.lastAdminAt ?? 0);
  return waiting ? 'Waiting' : 'Answered';
}

export function authorLabel(author: ThreadMessage['author']): string {
  return author === 'customer' ? 'You' : 'SpriteBrew support';
}

/** "1:02 PM" in the person's own time zone. */
export function clockTime(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(ms);
}

function dayKey(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(ms);
}

/** "today 1:02 PM", or "Nov 18", or "Nov 18, 2025" in another year. */
export function shortWhen(ms: number, now: number, timeZone?: string): string {
  if (dayKey(ms, timeZone) === dayKey(now, timeZone)) return `today ${clockTime(ms, timeZone)}`;
  const sameYear = dayKey(ms, timeZone).slice(0, 4) === dayKey(now, timeZone).slice(0, 4);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone }).format(ms);
}

/** A message's time: "1:02 PM" today, else "Nov 18, 1:02 PM". */
export function messageWhen(ms: number, now: number, timeZone?: string): string {
  if (dayKey(ms, timeZone) === dayKey(now, timeZone)) return clockTime(ms, timeZone);
  return `${shortWhen(ms, now, timeZone)}, ${clockTime(ms, timeZone)}`;
}

export function shortIdLabel(shortId: string): string {
  return `IN ${shortId}`;
}

/** "Started today 1:02 PM · Answered". */
export function startedLine(t: ThreadSummary, now: number, timeZone?: string): string {
  return `Started ${shortWhen(t.createdAt, now, timeZone)} · ${chipLabel(t)}`;
}

/** The list row as a screen reader hears it (DESIGN section 4). */
export function rowName(t: ThreadSummary, now: number, timeZone?: string): string {
  const parts = [kindLabel(t.kind), shortIdLabel(t.shortId), chipLabel(t)];
  if (t.unread) parts.push('new reply');
  parts.push(shortWhen(t.updatedAt, now, timeZone));
  return parts.join(', ');
}

/** "{0} / 4,000". */
export function counterText(body: string): string {
  return `${codePoints(body).toLocaleString('en-US')} / ${BODY_MAX.toLocaleString('en-US')}`;
}

/** Said only from 3,800 on: "{200} characters left". */
export function counterAnnouncement(body: string): string | null {
  const n = codePoints(body);
  if (n < 3800) return null;
  const left = Math.max(0, BODY_MAX - n);
  return `${left.toLocaleString('en-US')} ${left === 1 ? 'character' : 'characters'} left`;
}

export function overLimit(body: string): boolean {
  return codePoints(body) > BODY_MAX;
}

/** The badge's text: the count, up to "99+". */
export function badgeText(n: number): string {
  return n > 99 ? '99+' : String(n);
}

export function badgeAnnouncement(n: number): string {
  return `${badgeText(n)} new ${n === 1 ? 'reply' : 'replies'} in Help & messages`;
}

export type SendError =
  | 'threads_today'
  | 'messages_today'
  | 'too_fast'
  | 'blocked'
  | 'too_long'
  | 'empty'
  | 'not_found'
  | 'signin'
  | 'failed';

/** The one alert in the form (DESIGN section 1), in the person's own time. */
export function sendErrorLine(error: SendError, retryAt: number | null, timeZone?: string): string {
  const at = retryAt === null ? null : clockTime(retryAt, timeZone);
  switch (error) {
    case 'threads_today':
      return `You've reached today's limit of 3 new conversations.${at ? ` You can start another at ${at}.` : ''} You can still reply in the ones you have.`;
    case 'messages_today':
      return `You've sent 20 messages today.${at ? ` You can write again at ${at}.` : ''}`;
    case 'too_fast':
      return 'Please wait a few seconds before sending again.';
    case 'blocked':
      return 'Sending is turned off for this account. You can still read your conversations.';
    case 'too_long':
      return 'That message is over 4,000 characters. Shorten it, or split it into two.';
    case 'empty':
      return 'Write a message first.';
    case 'signin':
      return 'Your session ended. Sign in again, then send.';
    case 'not_found':
    case 'failed':
    default:
      return `Try again in a minute, or email ${SUPPORT_ADDRESS}.`;
  }
}

// ---------------------------------------------------------------------------
// Calls. Every call names the account it was made for; the page drops an
// answer whose account is no longer the one signed in (4.2).

/** The session's token; `fresh` asks Clerk for a new one, not its cache. */
export type GetToken = (opts?: { fresh?: boolean }) => Promise<string | null>;

export type CallResult<T> = { ok: true; data: T } | { ok: false; error: SendError; retryAt: number | null; status: number };

async function call<T>(getToken: GetToken, url: string, init: RequestInit = {}): Promise<CallResult<T>> {
  let res: Response;
  try {
    const send = async (fresh: boolean): Promise<Response | null> => {
      const token = await getToken(fresh ? { fresh: true } : undefined);
      if (!token) return null;
      return fetch(url, {
        ...init,
        cache: 'no-store',
        headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
      });
    };
    const first = await send(false);
    if (!first) return { ok: false, error: 'signin', retryAt: null, status: 401 };
    res = first;
    // A send whose token aged past the server's 5 minutes (4.11 step 7):
    // once more with a fresh token, the same body and the same key.
    if (res.status === 401 && init.method === 'POST') {
      const again = await send(true);
      if (!again) return { ok: false, error: 'signin', retryAt: null, status: 401 };
      res = again;
    }
  } catch {
    return { ok: false, error: 'failed', retryAt: null, status: 0 };
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // An empty or broken answer is a failure below.
  }
  if (res.ok) return { ok: true, data: body as T };
  const known: SendError[] = ['threads_today', 'messages_today', 'too_fast', 'blocked', 'too_long', 'empty', 'not_found', 'signin'];
  const error = known.includes(body.error as SendError) ? (body.error as SendError) : res.status === 401 ? 'signin' : 'failed';
  return { ok: false, error, retryAt: typeof body.retryAt === 'number' ? body.retryAt : null, status: res.status };
}

export function fetchThreads(getToken: GetToken) {
  return call<{ threads: ThreadSummary[] }>(getToken, '/api/inbox/threads');
}

export function fetchThread(getToken: GetToken, shortId: string) {
  return call<{ thread: ThreadSummary; messages: ThreadMessage[] }>(getToken, `/api/inbox/threads/${encodeURIComponent(shortId)}`);
}

export function fetchUnread(getToken: GetToken) {
  return call<{ unread: number }>(getToken, '/api/inbox/unread');
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function startThread(
  getToken: GetToken,
  input: { kind: InboxKind | null; body: string; clientKey: string; sourcePage: string | null }
) {
  return call<{ shortId: string; replayed: boolean }>(getToken, '/api/inbox/threads', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(input),
  });
}

export function sendReply(getToken: GetToken, shortId: string, input: { body: string; clientKey: string }) {
  return call<{ shortId: string; replayed: boolean }>(getToken, `/api/inbox/threads/${encodeURIComponent(shortId)}/messages`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(input),
  });
}

export function markSeen(getToken: GetToken, shortId: string, seenUpTo: number) {
  return call<{ ok: true }>(getToken, `/api/inbox/threads/${encodeURIComponent(shortId)}/read`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ seenUpTo }),
  });
}

/** A fresh key for one send; a retry of the same send reuses it. */
export function newClientKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `k_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** The page a person came from, sent only when it is one the server takes
 *  (text.ts), so a page it does not list never refuses the message. */
export function sourcePageOf(path: string | null): string | null {
  const p = parseSourcePage(path);
  return typeof p === 'string' ? p : null;
}

/** The newest message's time, for "seen up to". */
export function newestAt(messages: ThreadMessage[]): number | null {
  return messages.length ? messages[messages.length - 1].createdAt : null;
}
