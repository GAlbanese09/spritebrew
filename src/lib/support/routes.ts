/**
 * What every person route under /api/inbox shares (specs/support-inbox.md
 * draft 8, 4.2, 4.5): the sign-in, the origin rule, the store, the bounds on
 * a send, the answers for a refusal, and the notices. The account always
 * comes from the session, never from the body. Routes log codes only.
 */

import { getAuthedUserId } from '@/lib/edgeAuth';
import { addressBlocked, liveAddressBlock } from './adminStore';
import { blockHashOf, blockKey } from './blockHash';
import { verifiedPrimaryEmail } from './clerkEmail';
import { json, originAllowed, setting, siteOrigin, supportDb, supportEnv } from './env';
import { sendNotices, type NoticeSettings } from './notify';
import type { D1Db, PendingNotice, Refused } from './store';
import { checkBody, isClientKey, isShortId } from './text';

/** The largest send we read: a 4,000 code point body is at most 16 KB. */
export const MAX_REQUEST_BYTES = 32 * 1024;

export type Gate = { ok: true; userId: string; issuedAt: number | null; db: D1Db } | { ok: false; response: Response };

/** A write's session token must be at most this old (spec 4.5, 4.11).
 *  Clerk renews a token every minute, so a real page never meets it; a
 *  token taken from a page and replayed later does. */
export const TOKEN_MAX_AGE_MS = 5 * 60_000;

/** Signed in, an allowed origin, a fresh token for a write, and the store bound. */
export async function gate(request: Request, write: boolean): Promise<Gate> {
  if (!originAllowed(request, write)) return { ok: false, response: json({ error: 'origin' }, 403) };
  const auth = await getAuthedUserId(request);
  if ('error' in auth) return { ok: false, response: json({ error: 'signin', message: auth.error }, auth.status) };
  if (write && (auth.issuedAt === undefined || Date.now() - auth.issuedAt > TOKEN_MAX_AGE_MS)) {
    logCode('gate', 'token_age');
    return { ok: false, response: json({ error: 'signin' }, 401) };
  }
  const db = supportDb();
  if (!db) return { ok: false, response: json({ error: 'unavailable' }, 503) };
  return { ok: true, userId: auth.userId, issuedAt: auth.issuedAt ?? null, db };
}

/** The token's age checked again once a write's body is read (4.11 step
 *  2): a body held open past 5 minutes stores nothing. Null when fresh. */
export function staleAfterBody(g: { issuedAt: number | null }): Response | null {
  if (g.issuedAt !== null && Date.now() - g.issuedAt <= TOKEN_MAX_AGE_MS) return null;
  logCode('gate', 'token_age');
  return json({ error: 'signin' }, 401);
}

/**
 * 4.13: while any address block is live, a person's write reads the
 * account's verified primary address from Clerk and is refused as blocked
 * when its hash matches. No verified address is not blocked. A failed read,
 * or a missing key, refuses the write (fail closed). With no live block,
 * Clerk is not read. Null when the write may go on.
 */
export async function addressCheck(db: D1Db, userId: string): Promise<Response | null> {
  const now = Date.now();
  if (!(await liveAddressBlock(db, now))) return null;
  // No key: refuse before reading Clerk (AUDIT inbox-2 r1 L6); the owner's
  // list says why people cannot write.
  const key = blockKey();
  if (!key) {
    logCode('address_check', 'no_key');
    return json({ error: 'unavailable' }, 503);
  }
  const r = await verifiedPrimaryEmail(userId, AbortSignal.timeout(CLERK_LOOKUP_MS));
  if (!r.ok) {
    logCode('address_check', 'lookup_failed');
    return json({ error: 'unavailable' }, 503);
  }
  if (r.email === null) return null;
  if (!(await addressBlocked(db, await blockHashOf(r.email, key), now))) return null;
  logCode('address_check', 'blocked');
  return json({ error: 'blocked' }, 403);
}

/** How long a person's write waits on Clerk for 4.13's check. */
export const CLERK_LOOKUP_MS = 3000;

/** The JSON body of a send, read up to the limit. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_REQUEST_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REQUEST_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export type SendFields = { ok: true; body: string; clientKey: string } | { ok: false; response: Response };

export function sendFields(input: Record<string, unknown>): SendFields {
  if (!isClientKey(input.clientKey)) return { ok: false, response: json({ error: 'bad_request' }, 400) };
  const b = checkBody(input.body);
  if (!b.ok) return { ok: false, response: json({ error: b.reason === 'too_long' ? 'too_long' : 'empty' }, 400) };
  return { ok: true, body: b.body, clientKey: input.clientKey };
}

export async function shortIdOf(context: { params: Promise<{ shortId: string }> | { shortId: string } }): Promise<string | null> {
  const { shortId } = await Promise.resolve(context.params);
  return isShortId(shortId) ? shortId : null;
}

/** 404 alike for "no such thread" and "not yours". */
export function notFound(): Response {
  return json({ error: 'not_found' }, 404);
}

/** A refused write: the reason, and for a limit when they can write again. */
export function refused(r: Refused): Response {
  if (r.reason === 'not_found') return notFound();
  if (r.reason === 'blocked') return json({ error: 'blocked' }, 403);
  return json({ error: r.reason, retryAt: r.retryAt ?? null }, 429);
}

export function noticeSettings(): NoticeSettings | null {
  const env = supportEnv();
  if (!env) return null;
  return {
    env,
    origin: siteOrigin(env),
    resendKey: setting('SUPPORT_RESEND_KEY'),
    discordWebhook: setting('SUPPORT_DISCORD_WEBHOOK'),
    notifyTo: setting('SUPPORT_NOTIFY_TO'),
  };
}

/** The notices for a write, sent before the answer (4.4); never throws. */
export async function notify(db: D1Db, notices: PendingNotice[]): Promise<void> {
  if (notices.length === 0) return;
  const s = noticeSettings();
  if (!s) return;
  await sendNotices(db, notices, s, { fetch: (input, init) => fetch(input, init), lookupEmail: (id, signal) => verifiedPrimaryEmail(id, signal) });
}

/** One code line per refusal or fault; never an id, an address or text. */
export function logCode(route: string, code: string): void {
  console.warn(JSON.stringify({ source: 'inbox', route, code }));
}
