/**
 * The inbox's notices (specs/support-inbox.md draft 8, 4.4): the email to
 * us when a thread starts waiting, the email to the person when a reply
 * waits unread, and the Discord ping. Each carries the thread's short id and
 * a link, and nothing else: no name, email, account id, message text or
 * screenshot. Sent once each, with a 3-second limit, before the page gets
 * its answer; a failed send never fails the message, and its `mail_log` row
 * says so with a short code, never the provider's text. No retry in phase 1.
 */

import { claimHeldBack, markNotice, settleHeldBack, type D1Db, type PendingNotice } from './store';
import { kindLabel } from './text';
import type { SupportEnv } from './env';

export const SEND_TIMEOUT_MS = 3_000;

export interface NoticeSettings {
  env: SupportEnv;
  /** The site's own origin, for the links. */
  origin: string;
  /** SUPPORT_RESEND_KEY: a send-only key, kept apart from the contacts key. */
  resendKey: string | null;
  /** SUPPORT_DISCORD_WEBHOOK; dev's points at a test channel. */
  discordWebhook: string | null;
  /** SUPPORT_NOTIFY_TO: support@spritebrew.com in production, a test
   *  address in dev, where the person's email goes there too. */
  notifyTo: string | null;
}

export interface NoticeIo {
  fetch: typeof fetch;
  /** The account's verified primary address (clerkEmail.ts), read under the
   *  send's own limit: it stops when the signal does. */
  lookupEmail(userId: string, signal: AbortSignal): Promise<{ ok: true; email: string | null } | { ok: false }>;
}

/** The production mailbox: dev never mails it, whatever its setting says
 *  (AUDIT r1 L3). */
const PRODUCTION_MAILBOX = 'support@spritebrew.com';

export interface Email {
  from: string;
  to: string;
  reply_to?: string;
  subject: string;
  text: string;
  html: string;
}

const FROM_INBOX = 'SpriteBrew Inbox <inbox@mail.spritebrew.com>';
const FROM_SUPPORT = 'SpriteBrew Support <support@mail.spritebrew.com>';
const REPLY_TO = 'support@spritebrew.com';

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Only the eight letters of a short id may appear; anything else is refused. */
function safeShortId(shortId: string): string {
  if (!/^[2-9A-HJKMNP-Z]{8}$/.test(shortId)) throw new Error('bad short id');
  return shortId;
}

function prefix(env: SupportEnv): string {
  return env === 'production' ? '' : '[dev] ';
}

function heldBackLine(n: number): string {
  return n > 0 ? `${n} more ${n === 1 ? 'thread' : 'threads'} waited.` : '';
}

/** The two forms of an email's body; the HTML one escaped line by line. */
export function emailBody(lines: string[]): { text: string; html: string } {
  const kept = lines.filter(Boolean);
  return {
    text: kept.join('\n\n') + '\n',
    html: kept.map((l) => `<p>${escapeHtml(l)}</p>`).join(''),
  };
}

/** "New message waiting: IN 7K2Q9XMA (Question / need help)". */
export function emailToSupport(s: NoticeSettings, n: Pick<PendingNotice, 'shortId' | 'kind'>, heldBack: number, to: string): Email {
  const id = safeShortId(n.shortId);
  const link = `${s.origin}/admin/inbox?t=${id}`;
  return {
    from: FROM_INBOX,
    to,
    subject: `${prefix(s.env)}New message waiting: IN ${id} (${kindLabel(n.kind)})`,
    ...emailBody([`A message is waiting in the inbox: IN ${id}.`, link, heldBackLine(heldBack)]),
  };
}

/** "You have a reply from SpriteBrew support (IN 7K2Q9XMA)". */
export function emailToCustomer(s: NoticeSettings, n: Pick<PendingNotice, 'shortId'>, to: string): Email {
  const id = safeShortId(n.shortId);
  const link = `${s.origin}/messages?t=${id}`;
  return {
    from: FROM_SUPPORT,
    to,
    reply_to: REPLY_TO,
    subject: `${prefix(s.env)}You have a reply from SpriteBrew support (IN ${id})`,
    ...emailBody([`A reply is waiting for you in SpriteBrew: IN ${id}.`, link, 'Please answer in SpriteBrew.']),
  };
}

/** "New SpriteBrew support message" and the short id, nothing else (Q3). */
export function discordPing(s: NoticeSettings, n: Pick<PendingNotice, 'shortId'>, heldBack: number): { content: string; allowed_mentions: { parse: never[] } } {
  const id = safeShortId(n.shortId);
  const line = heldBackLine(heldBack);
  return {
    content: `${prefix(s.env)}New SpriteBrew support message: IN ${id}${line ? `\n${line}` : ''}`,
    allowed_mentions: { parse: [] },
  };
}

/** The one limit for a notice (AUDIT r1 M1): the address read and the send
 *  share it, and both stop when it runs out. */
interface Phase {
  /** Where the notice is when the limit runs out. */
  at: 'lookup' | 'send';
}

async function underLimit(ms: number, work: (signal: AbortSignal, phase: Phase) => Promise<string>): Promise<string> {
  const phase: Phase = { at: 'send' };
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  try {
    return await Promise.race([
      work(controller.signal, phase),
      new Promise<string>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          resolve(phase.at === 'lookup' ? 'lookup_timeout' : 'timeout');
        }, ms);
      }),
    ]);
  } catch {
    return timedOut ? (phase.at === 'lookup' ? 'lookup_timeout' : 'timeout') : 'error';
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function post(io: NoticeIo, url: string, init: RequestInit, signal: AbortSignal): Promise<string> {
  try {
    const res = await io.fetch(url, { ...init, signal });
    return res.ok ? 'ok' : `http_${res.status}`;
  } catch {
    return signal.aborted ? 'timeout' : 'error';
  }
}

function sendEmail(io: NoticeIo, key: string, email: Email, signal: AbortSignal): Promise<string> {
  return post(
    io,
    'https://api.resend.com/emails',
    { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(email) },
    signal
  );
}

/** Sends each pending notice once, then marks its row `sent` or `failed`
 *  with a short code. Never throws; a failure is the row's code. */
export async function sendNotices(
  db: D1Db,
  notices: PendingNotice[],
  s: NoticeSettings,
  io: NoticeIo,
  ms = SEND_TIMEOUT_MS
): Promise<void> {
  await Promise.all(
    notices.map(async (n) => {
      const code = await underLimit(ms, (signal, phase) => sendOne(db, n, s, io, signal, phase)).catch(() => 'error');
      try {
        // A send cut by the limit puts back any summary it claimed (AUDIT r2 N1).
        if (code !== 'ok') await settleHeldBack(db, n.id, false);
        await markNotice(db, n.id, code === 'ok', code);
      } catch {
        // The row stays pending; the admin page counts it.
      }
    })
  );
}

async function sendOne(db: D1Db, n: PendingNotice, s: NoticeSettings, io: NoticeIo, signal: AbortSignal, phase: Phase): Promise<string> {
  if (n.channel === 'discord') {
    if (!s.discordWebhook) return 'no_config';
    const payload = discordPing(s, n, 0);
    const held = await claimHeldBack(db, 'discord', n.id);
    const withHeld = held > 0 ? discordPing(s, n, held) : payload;
    const code = await post(io, s.discordWebhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(withHeld) }, signal);
    if (held > 0) await settleHeldBack(db, n.id, code === 'ok');
    return code;
  }
  if (!s.resendKey || !s.notifyTo) return 'no_config';
  // Inside a name or a list too (AUDIT r2 L3).
  if (s.env !== 'production' && s.notifyTo.toLowerCase().includes(PRODUCTION_MAILBOX)) return 'no_config';
  if (n.channel === 'to_support') {
    // Built before the claim, so a short id that is not one claims nothing.
    emailToSupport(s, n, 0, s.notifyTo);
    const held = await claimHeldBack(db, 'to_support', n.id);
    const code = await sendEmail(io, s.resendKey, emailToSupport(s, n, held, s.notifyTo), signal);
    if (held > 0) await settleHeldBack(db, n.id, code === 'ok');
    return code;
  }
  // To the person: only their verified primary address, read under this
  // notice's limit; in dev only the test address.
  let to: string;
  if (s.env === 'production') {
    phase.at = 'lookup';
    const read = await io.lookupEmail(n.userId, signal);
    phase.at = 'send';
    if (signal.aborted) return 'lookup_timeout';
    if (!read.ok) return 'lookup_failed';
    if (!read.email) return 'no_address';
    to = read.email;
  } else {
    to = s.notifyTo;
  }
  return sendEmail(io, s.resendKey, emailToCustomer(s, n, to), signal);
}
