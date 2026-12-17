/**
 * The person's inbox page, its words and its calls (specs/support-inbox.md
 * draft 8, 4.2; DESIGN design/support-inbox/screens.md section 1). Pure but
 * for the calls, which take the session's token getter, so the page and the
 * tests drive the same code. Nothing here is kept on the device.
 */

import { BODY_MAX, codePoints, kindLabel, parseSourcePage, type InboxKind } from './text';

import { frameSend, IMAGE_SEND_TYPE } from './frame';

export { frameSend, IMAGE_SEND_TYPE };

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
  /** The message's screenshot, "removed", or null (4.11). */
  image?: { id: string; kind: 'png' | 'jpg'; bytes: number; width: number; height: number; orientation: number } | 'removed' | null;
}

// ---------------------------------------------------------------------------
// Screenshots (4.11; DESIGN screens.md section 1).

export const ADD_SCREENSHOT = 'Add a screenshot';
export const SCREENSHOT_HINT = 'PNG or JPG, up to 5 MB';
export const IMAGE_REMOVED_LINE = 'Screenshot removed';
export const REMOVE_LABEL = 'Remove';
export const IMAGE_ALT = 'Your screenshot';
export const MAX_PICK_BYTES = 5 * 1024 * 1024;

export function imageLine(kind: 'png' | 'jpg'): string {
  return `Screenshot, ${kind === 'png' ? 'PNG' : 'JPG'}`;
}

/** A line for a picked file before any send, from what the browser says of
 *  it; only a hint, since the server reads the file itself. */
export function pickedFileHint(file: { size: number; type: string }): 'too_large' | 'not_image' | null {
  if (file.type !== 'image/png' && file.type !== 'image/jpeg') return 'not_image';
  if (file.size > MAX_PICK_BYTES) return 'too_large';
  return null;
}

/** How to show a picture by its EXIF orientation: mirror it, then turn it
 *  clockwise; `swap` when its width and height trade places. */
export function orientationOf(o: number): { turn: 0 | 90 | 180 | 270; mirror: boolean; swap: boolean } {
  switch (o) {
    case 2:
      return { turn: 0, mirror: true, swap: false };
    case 3:
      return { turn: 180, mirror: false, swap: false };
    case 4:
      return { turn: 180, mirror: true, swap: false };
    case 5:
      return { turn: 270, mirror: true, swap: true };
    case 6:
      return { turn: 90, mirror: false, swap: true };
    case 7:
      return { turn: 90, mirror: true, swap: true };
    case 8:
      return { turn: 270, mirror: false, swap: true };
    default:
      return { turn: 0, mirror: false, swap: false };
  }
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
  | 'images_today'
  | 'not_image'
  | 'unreadable'
  | 'too_large'
  | 'bad_size'
  | 'slow'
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
    case 'images_today':
      return `You've added 5 screenshots today.${at ? ` You can add more at ${at};` : ''} the text can go now.`;
    case 'not_image':
    case 'unreadable':
      return 'PNG or JPG only.';
    case 'too_large':
      return 'That screenshot is over 5 MB. Crop it, or capture a single window, and try again.';
    case 'bad_size':
      return 'That screenshot is over 4,096 pixels on a side. Crop it, or capture a single window, and try again.';
    case 'slow':
      return 'Your connection is slow. Try a smaller screenshot, or send the text on its own.';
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

async function call<T>(getToken: GetToken, url: string, init: RequestInit = {}, image = false): Promise<CallResult<T>> {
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
    // The page gets a fresh token before a screenshot send (4.11 step 2).
    const first = await send(image);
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
  // A screenshot send refused for its token's age twice (4.11 step 7).
  // Only the token-age refusal is "slow" (AUDIT inbox-3 r1 L10).
  if (image && res.status === 401 && body.reason === 'token_age') return { ok: false, error: 'slow', retryAt: null, status: 401 };
  const known: SendError[] = [
    'threads_today', 'messages_today', 'images_today', 'not_image', 'unreadable', 'too_large', 'bad_size',
    'too_fast', 'blocked', 'too_long', 'empty', 'not_found', 'signin',
  ];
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

/** A send's body: JSON, or with a screenshot one frame (frame.ts). */
function sendInit(fields: Record<string, unknown>, image: Uint8Array | null | undefined): RequestInit {
  if (!image) return { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(fields) };
  return { method: 'POST', headers: { 'Content-Type': IMAGE_SEND_TYPE }, body: frameSend(fields, image) as BodyInit };
}

export function startThread(
  getToken: GetToken,
  input: { kind: InboxKind | null; body: string; clientKey: string; sourcePage: string | null },
  image?: Uint8Array | null
) {
  return call<{ shortId: string; replayed: boolean }>(getToken, '/api/inbox/threads', sendInit(input, image), Boolean(image));
}

export function sendReply(getToken: GetToken, shortId: string, input: { body: string; clientKey: string }, image?: Uint8Array | null) {
  return call<{ shortId: string; replayed: boolean }>(
    getToken,
    `/api/inbox/threads/${encodeURIComponent(shortId)}/messages`,
    sendInit(input, image),
    Boolean(image)
  );
}

const imageUrl = (shortId: string, imageId: string) => `/api/inbox/threads/${encodeURIComponent(shortId)}/images/${encodeURIComponent(imageId)}`;

/** The person's own screenshot as a blob, kept only in memory; null when it
 *  is gone or the call fails. */
export async function fetchImage(getToken: GetToken, shortId: string, imageId: string): Promise<Blob | null> {
  try {
    const token = await getToken();
    if (!token) return null;
    const res = await fetch(imageUrl(shortId, imageId), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

export function removeImage(getToken: GetToken, shortId: string, imageId: string) {
  return call<{ ok: true }>(getToken, imageUrl(shortId, imageId), { method: 'POST', headers: JSON_HEADERS, body: '{}' });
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
